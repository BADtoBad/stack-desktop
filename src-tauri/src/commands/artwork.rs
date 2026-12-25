//! Read embedded artwork on demand. Never extract files into a sample library.
use std::{
    collections::VecDeque,
    fs::File,
    io::{self, Cursor, Read, Seek, SeekFrom},
    path::Path,
    sync::LazyLock,
};

use base64::{engine::general_purpose::STANDARD, Engine};
use id3::frame::PictureType;
use parking_lot::Mutex;
use rusqlite::OptionalExtension;
use tokio::sync::Semaphore;

use crate::{
    error::{Result, StackError},
    state::AppState,
};

static READERS: Semaphore = Semaphore::const_new(3);
pub(super) const MAX_BYTES: usize = 8 * 1024 * 1024;
type Thumbnails = VecDeque<(u128, String)>;
static THUMBS: LazyLock<Mutex<Thumbnails>> = LazyLock::new(Mutex::default);

#[tauri::command]
pub async fn get_asset_cover(
    id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Option<String>> {
    use super::splice_art::{self, Cover};
    let db = state.db.clone();
    let dir = state.settings_path.with_file_name("splice-covers");
    let permit = READERS
        .acquire()
        .await
        .map_err(|e| StackError::Other(e.to_string()))?;
    let result = tokio::task::spawn_blocking(move || -> Result<Option<Cover>> {
        let _permit = permit;
        let row: Option<(String, String, Option<String>)> = db
            .get()?
            .query_row(
                "SELECT a.path,COALESCE(a.content_hash,''),p.root_path FROM assets a
            LEFT JOIN packs p ON a.pack_id=p.id WHERE a.id=?1 AND a.type='sample'",
                [id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        let Some((path, hash, root)) = row else {
            return Ok(None);
        };
        if let Some(pic) = embedded(Path::new(&path)) {
            return Ok(Some(Cover::Ready(pic)));
        }
        if root
            .as_deref()
            .and_then(|p| super::pack_commands::find_user_cover(Path::new(p)))
            .is_some()
        {
            return Ok(None);
        }
        Ok(splice_art::lookup(&dir, &path, &hash))
    })
    .await
    .map_err(|e| StackError::Other(e.to_string()))??;
    Ok(match result {
        Some(Cover::Ready(pic)) => Some(pic),
        Some(Cover::Fetch(target, url)) => splice_art::fetch(target, url).await,
        None => None,
    })
}

// One background pass per requested pack, independent of row visibility.
// Release the DB connection before opening audio files, including offline disks.
static PACK_READER: Semaphore = Semaphore::const_new(1);

fn candidates(conn: &rusqlite::Connection, pack_id: &str) -> Result<Vec<String>> {
    let mut stmt = conn.prepare(
        "SELECT a.path FROM assets a JOIN packs p ON p.id=a.pack_id
         WHERE p.id=?1 AND p.kind!='project' AND a.type='sample'
         AND a.index_status!='missing' ORDER BY a.path",
    )?;
    let rows = stmt.query_map([pack_id], |row| row.get(0))?;
    Ok(rows.collect::<rusqlite::Result<_>>()?)
}

#[tauri::command]
pub async fn get_shared_pack_cover(
    pack_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Option<String>> {
    let db = state.db.clone();
    let permit = PACK_READER
        .acquire()
        .await
        .map_err(|e| StackError::Other(e.to_string()))?;
    tokio::task::spawn_blocking(move || {
        let _permit = permit;
        let paths = {
            let conn = db.get()?;
            candidates(&conn, &pack_id)?
        };
        Ok(paths.iter().find_map(|p| embedded(Path::new(p))))
    })
    .await
    .map_err(|e| StackError::Other(e.to_string()))?
}

// The ID3 reader seeks over PCM chunks (APIC can be after the sound). Bound
// actual reads independently of the size of the audio file.
struct MetadataReader(io::Take<File>);
impl Read for MetadataReader {
    fn read(&mut self, out: &mut [u8]) -> io::Result<usize> {
        self.0.read(out)
    }
}
impl Seek for MetadataReader {
    fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
        self.0.get_mut().seek(pos)
    }
}

fn embedded(path: &Path) -> Option<String> {
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    if matches!(ext.as_str(), "ogg" | "flac" | "opus") {
        use symphonia::core::meta::StandardVisualKey;
        let mut source = crate::metadata::audio_source::probe(path).ok()?;
        let mut tags = source.format.metadata();
        let pictures = tags.skip_to_latest()?.visuals();
        return pictures
            .iter()
            .filter(|v| matches!(v.usage, Some(StandardVisualKey::FrontCover)))
            .chain(
                pictures
                    .iter()
                    .filter(|v| !matches!(v.usage, Some(StandardVisualKey::FrontCover))),
            )
            .find_map(|v| thumbnail(&v.data));
    }
    if !matches!(
        ext.as_str(),
        "wav" | "wave" | "mp3" | "aiff" | "aif" | "aifc"
    ) {
        return None;
    }
    let reader = MetadataReader(File::open(path).ok()?.take((MAX_BYTES + 128 * 1024) as u64));
    let tag = id3::Tag::read_from2(reader).ok()?;
    id3_picture(&tag)
}

fn id3_picture(tag: &id3::Tag) -> Option<String> {
    tag.pictures()
        .filter(|p| p.picture_type == PictureType::CoverFront)
        .chain(
            tag.pictures()
                .filter(|p| p.picture_type != PictureType::CoverFront),
        )
        .find_map(|p| thumbnail(&p.data))
}

pub(super) fn thumbnail(bytes: &[u8]) -> Option<String> {
    scaled(bytes, 96)
}
pub(super) fn scaled(bytes: &[u8], side: u32) -> Option<String> {
    if bytes.len() > MAX_BYTES {
        return None;
    }
    // Many hundreds of samples can have exactly the same cover.
    let key = xxhash_rust::xxh3::xxh3_128(bytes) ^ u128::from(side);
    if let Some((_, url)) = THUMBS.lock().iter().find(|(k, _)| *k == key) {
        return Some(url.clone());
    }
    let mut reader = image::ImageReader::new(Cursor::new(bytes))
        .with_guessed_format()
        .ok()?;
    let mut limits = image::Limits::default();
    limits.max_image_width = Some(4096);
    limits.max_image_height = Some(4096);
    limits.max_alloc = Some(64 * 1024 * 1024);
    reader.limits(limits);
    let img = reader.decode().ok()?.thumbnail(side, side);
    let mut out = Cursor::new(Vec::new());
    img.write_to(&mut out, image::ImageFormat::Png).ok()?;
    let url = format!(
        "data:image/png;base64,{}",
        STANDARD.encode(out.into_inner())
    );
    let mut cache = THUMBS.lock();
    if cache.len() == 64 {
        cache.pop_front();
    }
    cache.push_back((key, url.clone()));
    Some(url)
}

#[cfg(test)]
mod tests {
    use super::*;
    use id3::{frame::Picture, TagLike, Version};

    #[test]
    fn shared_cover_is_scoped_to_live_samples_in_one_pack() {
        let db = rusqlite::Connection::open_in_memory().unwrap();
        db.execute_batch("CREATE TABLE packs(id TEXT,kind TEXT);
            CREATE TABLE assets(path TEXT, pack_id TEXT, type TEXT, index_status TEXT);
            INSERT INTO packs VALUES ('a','pack'),('b','pack'),('c','project');
            INSERT INTO assets VALUES ('z.wav','a','sample','indexed'),('x.wav','a','sample','missing'),
            ('p.mid','a','midi','indexed'),('b.wav','b','sample','indexed'),
            ('a.wav','a','sample','indexed'),('c.wav','c','sample','indexed');").unwrap();
        assert_eq!(candidates(&db, "a").unwrap(), ["a.wav", "z.wav"]);
        assert!(candidates(&db, "c").unwrap().is_empty());
        assert!(candidates(&db, "unknown").unwrap().is_empty());
    }

    #[test]
    fn wav_art_after_padded_audio() {
        let png = include_bytes!("../../icons/32x32.png");
        let mut tag = id3::Tag::new();
        tag.add_frame(Picture {
            mime_type: "image/png".into(),
            picture_type: PictureType::CoverFront,
            description: String::new(),
            data: png.to_vec(),
        });
        let mut body = Vec::new();
        tag.write_to(&mut body, Version::Id3v24).unwrap();
        let mut wav = b"RIFF\0\0\0\0WAVEdata\x03\0\0\0abc\0ID3 ".to_vec();
        wav.extend_from_slice(&(body.len() as u32).to_le_bytes());
        wav.extend(body);
        let size = (wav.len() - 8) as u32;
        wav[4..8].copy_from_slice(&size.to_le_bytes());
        let parsed = id3::Tag::read_from2(Cursor::new(wav)).unwrap();
        let url = id3_picture(&parsed).unwrap();
        let bytes = STANDARD
            .decode(url.strip_prefix("data:image/png;base64,").unwrap())
            .unwrap();
        let image = image::load_from_memory(&bytes).unwrap();
        assert!(image.width() <= 96 && image.height() <= 96);
    }

    #[test]
    fn missing_or_invalid_images_fall_back() {
        assert_eq!(id3_picture(&id3::Tag::new()), None);
        assert_eq!(thumbnail(b"not a picture"), None);
        assert_eq!(thumbnail(&vec![0; MAX_BYTES + 1]), None);
    }
}
