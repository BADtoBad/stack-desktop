//! Original pack metadata, sample types and search facets.
use super::{artwork, splice_art};
use crate::{db::query_builder::build_where, error::Result, models::AssetFilters};
use rusqlite::{params_from_iter, Connection, OpenFlags};
use serde::Serialize;
use serde_json::{json, Value};
use std::{
    collections::{HashMap, HashSet},
    fs,
    io::Read,
    path::Path,
    time::Duration,
};

#[derive(Default)]
struct Sources {
    types: HashMap<(String, String), String>,
    hashes: HashMap<String, String>,
    paths: HashMap<String, String>,
    details: HashMap<String, (String, String, String)>,
}
impl Sources {
    fn read(dir: &Path) -> Self {
        let mut s = Self::default();
        let Ok(seed) = fs::File::open(dir.join("index.json")) else {
            return s;
        };
        s.hashes = serde_json::from_reader(seed.take(32 * 1024 * 1024)).unwrap_or_default();
        let Some(support) = dir.parent().and_then(Path::parent) else {
            return s;
        };
        if let Ok(list) = fs::read_dir(support.join("com.splice.Splice/users/default")) {
            for user in list.flatten() {
                let _ = s.read_db(&user.path().join("sounds.db"));
            }
        }
        s
    }
    fn read_db(&mut self, path: &Path) -> rusqlite::Result<()> {
        let db = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY)?;
        db.busy_timeout(Duration::from_millis(120))?;
        let mut p=db.prepare("SELECT uuid,name,coalesce(provider_name,''),coalesce(genre,'') FROM packs WHERE name IS NOT NULL")?;
        for r in p
            .query_map([], |r| {
                Ok((r.get::<_, String>(0)?, (r.get(1)?, r.get(2)?, r.get(3)?)))
            })?
            .flatten()
        {
            self.details.insert(r.0, r.1);
        }
        let mut q = db.prepare("SELECT local_path,pack_uuid FROM samples WHERE local_path<>''")?;
        for r in q.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))?.flatten() {
            self.paths.insert(r.0, r.1);
        }
        let mut types=db.prepare("SELECT pack_uuid,filename,sample_type FROM samples WHERE sample_type IN ('oneshot','loop')")?;
        for ((pack, name), kind) in types
            .query_map([], |r| {
                Ok((
                    (r.get::<_, String>(0)?, r.get::<_, String>(1)?),
                    r.get::<_, String>(2)?,
                ))
            })?
            .flatten()
        {
            self.types
                .entry((pack, name))
                .and_modify(|prev| {
                    if prev != &kind {
                        prev.clear()
                    }
                })
                .or_insert(kind);
        }
        Ok(())
    }
    fn kind(&self, hash: Option<&str>, path: &str, name: &str) -> Option<String> {
        let pack = hash
            .and_then(|h| self.hashes.get(h))
            .or_else(|| self.paths.get(path))?;
        self.types
            .get(&(pack.clone(), name.to_owned()))
            .filter(|v| !v.is_empty())
            .cloned()
    }
}

// A fast, shared lookup for the indexer's workers. Rebuild on library reconciliation.
static CURRENT: parking_lot::RwLock<Option<Sources>> = parking_lot::RwLock::new(None);
pub(crate) fn source_type(hash: Option<&str>, path: &str, name: &str) -> Option<String> {
    CURRENT.read().as_ref()?.kind(hash, path, name)
}
pub(crate) fn sync_types(c: &mut Connection, dir: &Path) -> Result<usize> {
    let sources = Sources::read(dir);
    if sources.types.is_empty() {
        return Ok(0);
    }
    let mut changes = Vec::new();
    {
        let mut q=c.prepare("SELECT id,content_hash,path,filename,loop_type FROM assets WHERE type='sample' AND index_status!='missing'")?;
        let mut rows = q.query([])?;
        while let Some(r) = rows.next()? {
            let hash: Option<String> = r.get(1)?;
            let path: String = r.get(2)?;
            let name: String = r.get(3)?;
            let previous: Option<String> = r.get(4)?;
            if let Some(kind) = sources.kind(hash.as_deref(), &path, &name) {
                if Some(&kind) != previous.as_ref() {
                    changes.push((r.get::<_, String>(0)?, kind, path, hash));
                }
            }
        }
    }
    *CURRENT.write() = Some(sources);
    if !changes.is_empty() {
        let tx = c.transaction()?;
        {
            let mut update=tx.prepare("UPDATE assets SET loop_type=?1 WHERE id=?2 AND path=?3 AND content_hash IS ?4 AND type='sample'")?;
            for (id, kind, path, hash) in &changes {
                update.execute(rusqlite::params![kind, id, path, hash])?;
            }
        }
        tx.commit()?;
    }
    Ok(changes.len())
}
#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
struct Card {
    key: String,
    name: String,
    vendor: String,
    genre: String,
    cover: Option<String>,
    pack_id: Option<String>,
    root: Option<String>,
    ids: Vec<String>,
    count: usize,
    added: i64,
    by_name: bool,
}
fn packs(c: &Connection, dir: &Path, mut f: AssetFilters) -> Result<Value> {
    let sources = Sources::read(dir);
    let needle = f.query.trim().to_lowercase();
    let mut matches = HashSet::new();
    if !needle.is_empty() {
        let (w, p) = build_where(&f);
        let mut stmt = c.prepare(&format!("SELECT id FROM assets WHERE 1=1{w}"))?;
        matches = stmt
            .query_map(params_from_iter(p), |r| r.get::<_, String>(0))?
            .collect::<rusqlite::Result<_>>()?;
    }
    f.query.clear();
    // The card count follows the filters, but the detail scope always owns
    // the complete pack, including the opposite loop type.
    let (filtered, params) = build_where(&f);
    let mut eligible_stmt = c.prepare(&format!("SELECT id FROM assets WHERE 1=1{filtered}"))?;
    let eligible = eligible_stmt
        .query_map(params_from_iter(params), |r| r.get::<_, String>(0))?
        .collect::<rusqlite::Result<HashSet<_>>>()?;
    let (w, p) = build_where(&AssetFilters {
        types: vec!["sample".into()],
        ..Default::default()
    });
    let mut stmt=c.prepare(&format!("SELECT a.id,a.path,a.content_hash,a.pack_id,p.root_path,coalesce(p.name,a.pack_name,''),coalesce(p.vendor,''),coalesce(p.genre,''),a.created_at
        FROM (SELECT * FROM assets WHERE 1=1{w}) a LEFT JOIN packs p ON a.pack_id=p.id WHERE coalesce(p.kind,'pack')!='project' ORDER BY a.id"))?;
    let mut rows = stmt.query(params_from_iter(p))?;
    let mut cards = HashMap::new();
    while let Some(row) = rows.next()? {
        let id: String = row.get(0)?;
        let path: String = row.get(1)?;
        let hash: Option<String> = row.get(2)?;
        let pack_id: Option<String> = row.get(3)?;
        let root: Option<String> = row.get(4)?;
        let cover = hash
            .as_ref()
            .and_then(|h| sources.hashes.get(h))
            .or_else(|| sources.paths.get(&path))
            .cloned();
        let folder = Path::new(&path).parent().unwrap_or(Path::new(""));
        let key = cover
            .as_ref()
            .map(|s| format!("splice/{s}"))
            .unwrap_or_else(|| {
                format!(
                    "local/{}",
                    pack_id.as_deref().unwrap_or(&folder.to_string_lossy())
                )
            });
        let native = (
            row.get::<_, String>(5)?,
            row.get::<_, String>(6)?,
            row.get::<_, String>(7)?,
        );
        let (name, vendor, genre) = cover
            .as_ref()
            .and_then(|u| sources.details.get(u))
            .cloned()
            .unwrap_or(native);
        let card = cards.entry(key.clone()).or_insert_with(|| {
            let name = if name.is_empty() {
                folder
                    .file_name()
                    .unwrap_or_default()
                    .to_string_lossy()
                    .to_string()
            } else {
                name
            };
            let by_name = !needle.is_empty()
                && format!("{name} {vendor} {genre}")
                    .to_lowercase()
                    .contains(&needle);
            let local = cover.is_none();
            Card {
                key,
                name,
                vendor,
                genre,
                cover,
                by_name,
                pack_id: if local { pack_id } else { None },
                root: if local { root } else { None },
                ..Default::default()
            }
        });
        if eligible.contains(&id) && (needle.is_empty() || card.by_name || matches.contains(&id)) {
            card.count += 1
        }
        card.added = card.added.max(row.get(8)?);
        card.ids.push(id);
    }
    Ok(json!(cards
        .into_values()
        .filter(|g| g.count > 0)
        .collect::<Vec<_>>()))
}
pub fn run(c: &Connection, dir: &Path, op: &str, a: &Value) -> Result<Value> {
    if op == "pack_image" {
        let Some(id) = a["id"].as_str().filter(|s| splice_art::valid_id(s)) else {
            return Ok(Value::Null);
        };
        let Ok(file) = fs::File::open(dir.join(format!("{id}.img"))) else {
            return Ok(Value::Null);
        };
        let mut bytes = Vec::new();
        file.take(artwork::MAX_BYTES as u64 + 1)
            .read_to_end(&mut bytes)?;
        return Ok(json!(artwork::scaled(&bytes, 360)));
    }
    let f: AssetFilters = serde_json::from_value(a["filters"].clone())?;
    if op == "browse_packs" {
        return packs(c, dir, f);
    }
    let (w, p) = build_where(&f);
    let mut q=c.prepare(&format!("SELECT j.value,count(*) FROM (SELECT user_tags FROM assets WHERE 1=1{w}) a JOIN json_each(CASE WHEN json_valid(a.user_tags) THEN a.user_tags ELSE '[]' END) j WHERE j.type='text' AND substr(j.value,1,2)!='__' GROUP BY j.value ORDER BY 2 DESC,1"))?;
    let counts = q
        .query_map(params_from_iter(p), |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?))
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!(counts))
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn source_type_requires_an_exact_pack_and_file() {
        let mut s = Sources::default();
        s.hashes.insert("moved".into(), "p".into());
        s.paths.insert("/pack/tone.wav".into(), "q".into());
        s.types
            .insert(("p".into(), "tone.wav".into()), "oneshot".into());
        s.types
            .insert(("q".into(), "tone.wav".into()), "loop".into());
        assert_eq!(
            s.kind(Some("moved"), "/copy/tone.wav", "tone.wav")
                .as_deref(),
            Some("oneshot")
        );
        assert_eq!(
            s.kind(None, "/pack/tone.wav", "tone.wav").as_deref(),
            Some("loop")
        );
        assert_eq!(s.kind(None, "/other/tone.wav", "tone.wav"), None);
        assert_eq!(s.kind(Some("moved"), "/copy/other.wav", "other.wav"), None);
    }
    #[test]
    #[ignore = "Read only integration test with a real catalog"]
    fn catalog_snapshot() {
        let path = std::path::PathBuf::from(std::env::var("STACK_TEST_DIR").unwrap());
        let db =
            Connection::open_with_flags(path.join("stack.db"), OpenFlags::SQLITE_OPEN_READ_ONLY)
                .unwrap();
        let root = path.join("splice-covers");
        let mut f = AssetFilters {
            types: vec!["sample".into()],
            ..Default::default()
        };
        let cards = packs(&db, &root, f.clone()).unwrap();
        let rows = cards.as_array().unwrap();
        let count = |f: &AssetFilters| {
            let q = crate::db::query_builder::build_count(f);
            db.query_row(&q.sql, params_from_iter(q.params), |r| r.get::<_, usize>(0))
                .unwrap()
        };
        let n = count(&f);
        assert_eq!(
            n,
            rows.iter()
                .map(|r| r["ids"].as_array().unwrap().len())
                .sum::<usize>()
        );
        let mut total = 0;
        for card in rows {
            f.source_ids = Some(serde_json::from_value(card["ids"].clone()).unwrap());
            assert_eq!(count(&f), card["count"].as_u64().unwrap() as usize);
            total += count(&f);
        }
        assert_eq!(total, n);
        f.source_ids = None;
        for t in ["loop", "oneshot"] {
            f.loop_types = vec![t.into()];
            println!("{t} {}", count(&f));
            assert!(count(&f) > 0)
        }
        f.loop_types.clear();
        for term in [
            "风声",
            "wind",
            "forest rain",
            "森林 雨声",
            "woosh",
            "科幻",
            "sci fi",
            "rain",
        ] {
            f.query = term.into();
            let nr = count(&f);
            println!("{term} {nr}");
            assert!(nr > 0);
            let res = packs(&db, &root, f.clone()).unwrap();
            assert!(!res.as_array().unwrap().is_empty());
        }
        f.query.clear();
        f.keywords = vec!["环境声".into(), "森林".into()];
        assert!(count(&f) > 0);
        assert!(
            run(&db, &root, "search_tags", &json!({"filters":f}))
                .unwrap()
                .as_array()
                .unwrap()
                .len()
                > 1
        );
        println!("{} packs {n} samples", rows.len());
    }
}
