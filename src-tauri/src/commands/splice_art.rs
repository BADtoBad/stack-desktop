//! Optional local Splice cover cache. Enabled only for libraries with a seeded
//! splice-covers/index.json. Splice's database is never opened for writing.
use super::artwork::{thumbnail, MAX_BYTES};
use rusqlite::{Connection, OpenFlags};
use std::{
    collections::HashMap,
    fs::{self, File},
    io::Read,
    path::{Path, PathBuf},
    sync::OnceLock,
    time::Duration,
};

type Index = HashMap<String, String>;
static SEED: OnceLock<Index> = OnceLock::new();
static FETCH: tokio::sync::Semaphore = tokio::sync::Semaphore::const_new(2);
const PREFIX: &str = "https://splice-res.cloudinary.com/image/upload/";

pub(super) enum Cover {
    Ready(String),
    Fetch(PathBuf, String),
}

pub(super) fn valid_id(id: &str) -> bool {
    matches!(id.len(), 36 | 43) && id.bytes().all(|c| c.is_ascii_hexdigit() || c == b'-')
}

fn read_cover(file: &Path) -> Option<String> {
    let mut bytes = Vec::new();
    File::open(file)
        .ok()?
        .take(MAX_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    thumbnail(&bytes)
}

fn local_pack(db: &Path, path: &str) -> Option<(String, String)> {
    let conn = Connection::open_with_flags(db, OpenFlags::SQLITE_OPEN_READ_ONLY).ok()?;
    conn.busy_timeout(Duration::from_millis(100)).ok()?;
    conn.query_row("SELECT p.uuid,p.cover_url FROM samples s JOIN packs p ON p.uuid=s.pack_uuid WHERE s.local_path=?1 AND s.local_path<>'' LIMIT 1",[path],|r|Ok((r.get(0)?,r.get(1)?))).ok()
}

pub(super) fn lookup(dir: &Path, path: &str, hash: &str) -> Option<Cover> {
    let seed = dir.join("index.json");
    if !seed.is_file() {
        return None;
    }
    // The content key keeps artwork available after a move or Splice cleanup.
    let index = SEED.get_or_init(|| {
        File::open(seed)
            .ok()
            .and_then(|f| serde_json::from_reader(f.take(32 * 1024 * 1024)).ok())
            .unwrap_or_default()
    });
    if let Some(id) = index.get(hash).filter(|s| valid_id(s)) {
        if let Some(pic) = read_cover(&dir.join(format!("{id}.img"))) {
            return Some(Cover::Ready(pic));
        }
    }
    let users = dir
        .parent()?
        .parent()?
        .join("com.splice.Splice/users/default");
    for entry in fs::read_dir(users).ok()?.flatten() {
        let db = entry.path().join("sounds.db");
        let Some((id, url)) = local_pack(&db, path) else {
            continue;
        };
        if !valid_id(&id) {
            continue;
        }
        let target = dir.join(format!("{id}.img"));
        if let Some(pic) = read_cover(&target) {
            return Some(Cover::Ready(pic));
        }
        if url.starts_with(PREFIX) {
            return Some(Cover::Fetch(target, url));
        }
    }
    None
}

pub(super) async fn fetch(target: PathBuf, url: String) -> Option<String> {
    if !url.starts_with(PREFIX) {
        return None;
    }
    let _permit = FETCH.acquire().await.ok()?;
    let dst = target.clone();
    if let Some(pic) = tokio::task::spawn_blocking(move || read_cover(&dst))
        .await
        .ok()?
    {
        return Some(pic);
    }
    let client = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(6))
        .build()
        .ok()?;
    let mut res = client
        .get(url)
        .header("Accept", "image/jpeg,image/png,image/webp")
        .send()
        .await
        .ok()?;
    if !res.status().is_success() {
        return None;
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = res.chunk().await.ok()? {
        if bytes.len() + chunk.len() > MAX_BYTES {
            return None;
        }
        bytes.extend_from_slice(&chunk);
    }
    tokio::task::spawn_blocking(move || {
        let pic = thumbnail(&bytes)?;
        let tmp = target.with_extension(uuid::Uuid::new_v4().to_string());
        if fs::write(&tmp, bytes).is_err() || fs::rename(&tmp, target).is_err() {
            let _ = fs::remove_file(tmp);
        }
        Some(pic)
    })
    .await
    .ok()?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn ids_and_hosts() {
        assert!(valid_id("89e4d764-05da-3a80-4816-e5d0fb0d5e6cd03ebcb"));
        assert!(!valid_id("../../../../../../../../abcdefabcdef"));
        assert!(!"https://splice-res.cloudinary.com.example/image/upload/x".starts_with(PREFIX));
    }
    #[test]
    fn exact_paths_only() {
        let file = std::env::temp_dir().join(uuid::Uuid::new_v4().to_string());
        let c = Connection::open(&file).unwrap();
        c.execute_batch(
            "CREATE TABLE samples(local_path,pack_uuid); CREATE TABLE packs(uuid,cover_url);
    INSERT INTO samples VALUES('/one/a.wav','first'),('/two/a.wav','second');
    INSERT INTO packs VALUES('first','x'),('second','y');",
        )
        .unwrap();
        assert_eq!(local_pack(&file, "/two/a.wav").unwrap().1, "y");
        assert!(local_pack(&file, "/three/a.wav").is_none());
        drop(c);
        fs::remove_file(file).unwrap();
    }
    #[test]
    #[ignore = "Requires a locally seeded test library"]
    fn seeded_art() {
        let dir = PathBuf::from(std::env::var("STACK_COVER_TEST").unwrap());
        let index: Index =
            serde_json::from_reader(File::open(dir.join("index.json")).unwrap()).unwrap();
        assert!(!index.is_empty());
        for hash in index.keys() {
            assert!(matches!(
                lookup(&dir, "/offline/test.wav", hash),
                Some(Cover::Ready(_))
            ));
        }
    }
}
