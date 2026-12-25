//! Folder, collection and batch operations shared by Tauri and the stdio MCP binary.
use crate::{
    db::{AssetRepository, DatabasePool, PackRepository},
    error::{Result, StackError},
    models::{Asset, AssetFilters, SortOptions},
    state::AppState,
};
use rusqlite::{params, Connection, OptionalExtension, TransactionBehavior};
use serde_json::{json, Value};
use std::{
    path::Path,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};
#[cfg(feature = "demo-library")]
use tauri::Manager;
use uuid::Uuid;

fn id() -> String {
    Uuid::new_v4().to_string()
}
fn now() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_millis() as i64
}
fn invalid(reason: &str) -> StackError {
    StackError::Other(reason.to_owned())
}
fn text<'a>(a: &'a Value, k: &str) -> Result<&'a str> {
    a[k].as_str()
        .map(str::trim)
        .filter(|s| !s.is_empty() && s.len() <= 1024 && !s.chars().any(char::is_control))
        .ok_or_else(|| invalid(&format!("Invalid or missing {k}")))
}
fn strings(a: &Value, key: &str, limit: usize) -> Result<Vec<String>> {
    let vs = a[key]
        .as_array()
        .ok_or_else(|| invalid(&format!("Expected an array: {key}")))?;
    if vs.is_empty() || vs.len() > limit {
        return Err(invalid(&format!("{key} must contain 1–{limit} items")));
    }
    let mut items = vec![];
    for v in vs {
        let s = v
            .as_str()
            .map(str::trim)
            .filter(|s| {
                !s.is_empty() && s.chars().count() <= 100 && !s.chars().any(char::is_control)
            })
            .ok_or_else(|| invalid("Invalid ID or tag"))?;
        if !items.iter().any(|x| x == s) {
            items.push(s.to_owned())
        }
    }
    Ok(items)
}
fn require_collection(c: &Connection, sid: &str) -> Result<()> {
    if !c.query_row(
        "SELECT EXISTS(SELECT 1 FROM stacks WHERE id=?)",
        [sid],
        |r| r.get::<_, bool>(0),
    )? {
        return Err(invalid("Collection no longer exists"));
    }
    Ok(())
}
fn revision(c: &Connection) -> Result<i64> {
    Ok(c.query_row(
        "SELECT CAST(value AS INTEGER) FROM studio_meta WHERE key='revision'",
        [],
        |r| r.get(0),
    )?)
}

#[cfg(feature = "demo-library")]
pub fn install_demo(app: &tauri::AppHandle, db: &Arc<DatabasePool>, data: &Path) -> Result<()> {
    let mut c = db.get()?;
    let occupied = c.query_row(
        "SELECT EXISTS(SELECT 1 FROM studio_meta WHERE key='demo')
         OR EXISTS(SELECT 1 FROM watched_folders) OR EXISTS(SELECT 1 FROM assets)
         OR EXISTS(SELECT 1 FROM stacks)",
        [],
        |row| row.get::<_, bool>(0),
    )?;
    if occupied {
        return Ok(());
    }
    let src = app.path().resource_dir()?.join("Demo Library");
    if !src.is_dir() {
        return Ok(());
    }
    let root = data.join("Studio Sounds");
    // A writable copy survives moving the app and is separate from the signed bundle.
    for entry in walkdir::WalkDir::new(&src)
        .into_iter()
        .flatten()
        .filter(|e| e.file_type().is_file())
    {
        let dest = root.join(entry.path().strip_prefix(&src).unwrap());
        if let Some(parent) = dest.parent() {
            std::fs::create_dir_all(parent)?
        }
        if !dest.exists() {
            std::fs::copy(entry.path(), dest)?;
        }
    }
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let t = now();
    tx.execute(
        "INSERT INTO watched_folders(id,path,is_active,added_at,kind) VALUES(?,?,1,?,'pack')",
        params![id(), root.to_string_lossy(), t / 1000],
    )?;
    tx.execute(
        "INSERT INTO studio_meta VALUES('demo',?)",
        [root.to_string_lossy()],
    )?;
    // A pack is a physical folder, while collections group packs by purpose.
    let groups = [
        ("demo-film", "Film & Motion", None, "#FF876D", "film"),
        ("demo-move", "Transitions", Some("demo-film"), "#FF9569", "swoosh"),
        ("demo-hit", "Impacts", Some("demo-film"), "#F8BB5B", "hit"),
        ("demo-foley", "Metal Foley", None, "#70D7CD", "gear"),
        ("demo-ui", "Interface", None, "#8EA9FF", "signal"),
        ("demo-rhythm", "Rhythm", None, "#BF9DFB", "drum"),
        ("demo-loops", "Percussion Loops", Some("demo-rhythm"), "#D799F3", "loop"),
        ("demo-pulse", "Pulse Loops", Some("demo-rhythm"), "#F589AE", "wave"),
    ];
    for (i, (sid, label, parent, color, icon)) in groups.iter().enumerate() {
        tx.execute(
            "INSERT INTO stacks(id,name,parent_id,color,created_at) VALUES(?,?,?,?,?)",
            params![sid, label, parent, color, t + i as i64],
        )?;
        tx.execute("INSERT INTO studio_meta VALUES(?,?)", params![format!("collection-icon:{sid}"), icon])?;
    }
    let catalog = root.join("library.json");
    if catalog.is_file() {
        #[derive(serde::Deserialize)]
        struct Sound {
            path: String,
            collection: String,
            tags: Vec<String>,
        }
        let sounds: Vec<Sound> = serde_json::from_slice(&std::fs::read(catalog)?)?;
        for sound in sounds {
            if !Path::new(&sound.path).components().all(|c| matches!(c, std::path::Component::Normal(_))) {
                continue;
            }
            let absolute = root.join(sound.path);
            if !absolute.is_file() { continue; }
            let path = absolute.to_string_lossy();
            tx.execute("INSERT INTO studio_seed(path,collection_id) VALUES(?,?)", params![path, sound.collection])?;
            tx.execute("INSERT INTO studio_meta VALUES(?,?)", params![format!("demo-tags:{path}"), serde_json::to_string(&sound.tags)?])?;
        }
    }
    tx.commit()?;
    Ok(())
}

fn collections(c: &Connection) -> Result<Value> {
    let mut q=c.prepare("WITH RECURSIVE family(root,member) AS (
        SELECT id,id FROM stacks UNION SELECT f.root,s.id FROM family f JOIN stacks s ON s.parent_id=f.member
    ) SELECT s.id,s.name,s.parent_id,s.color,COUNT(DISTINCT a.id),
        COUNT(DISTINCT CASE WHEN f.member=s.id THEN a.id END),
        (SELECT value FROM studio_meta WHERE key='collection-icon:' || s.id)
        FROM stacks s JOIN family f ON f.root=s.id LEFT JOIN stack_assets sa ON sa.stack_id=f.member
        LEFT JOIN assets a ON a.id=sa.asset_id AND a.index_status!='missing'
        GROUP BY s.id ORDER BY s.created_at,s.name")?;
    let items = q
        .query_map([], |r| {
            Ok(
                json!({"id":r.get::<_,String>(0)?,"name":r.get::<_,String>(1)?,
        "parentId":r.get::<_,Option<String>>(2)?,"color":r.get::<_,Option<String>>(3)?,
        "count":r.get::<_,i64>(4)?,"directCount":r.get::<_,i64>(5)?,"icon":r.get::<_,Option<String>>(6)?}),
            )
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?;
    Ok(json!({"collections":items,"revision":revision(c)?}))
}
fn summary(a: Asset) -> Value {
    json!({"id":a.id,"filename":a.filename,"path":a.path,"type":a.asset_type,"durationMs":a.duration_ms,
        "sampleRate":a.sample_rate,"channels":a.channels,"tags":a.user_tags,"favorite":a.is_favorite,
        "pack":a.pack_name,"instrument":a.instrument,"bpm":a.bpm,"key":a.key_note})
}
fn save_collection(c: &Connection, a: &Value, create: bool) -> Result<Value> {
    let sid = if create { id() } else { text(a, "id")?.into() };
    if !create {
        require_collection(c, &sid)?
    }
    let name = text(a, "name")?;
    if name.chars().count() > 80 {
        return Err(invalid("名称最多 80 个字符"));
    }
    let parent = if a["parentId"].is_null() {
        None
    } else {
        Some(text(a, "parentId")?)
    };
    if let Some(p) = parent {
        require_collection(c, p)?;
        let cycle=c.query_row("WITH RECURSIVE ancestors(id) AS (SELECT ? UNION SELECT s.parent_id FROM stacks s JOIN ancestors a ON s.id=a.id) SELECT EXISTS(SELECT 1 FROM ancestors WHERE id=?)", params![p,sid],|r|r.get::<_,bool>(0))?;
        if cycle {
            return Err(invalid("不能移动到自身或自己的子清单中"));
        }
    }
    if let Some(existing) = c
        .query_row(
            "SELECT id FROM stacks WHERE parent_id IS ? AND name=? COLLATE NOCASE AND id<>?",
            params![parent, name, sid],
            |r| r.get::<_, String>(0),
        )
        .optional()?
    {
        if create {
            return Ok(json!({"id":existing,"created":false,"name":name,"parentId":parent}));
        }
        return Err(invalid("同一级已经有同名清单"));
    }
    let color = a["color"].as_str().unwrap_or("#FD7554");
    if color.len() != 7
        || !color.starts_with('#')
        || !color[1..].bytes().all(|b| b.is_ascii_hexdigit())
    {
        return Err(invalid("Invalid color"));
    }
    c.execute("INSERT INTO stacks(id,name,parent_id,color,created_at) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,parent_id=excluded.parent_id,color=excluded.color",params![sid,name,parent,color,now()])?;
    // Missing field preserves the existing preference for older clients.
    if let Some(icon) = a.get("icon") {
        let key = format!("collection-icon:{sid}");
        if icon.is_null() {
            c.execute("DELETE FROM studio_meta WHERE key=?", [key])?;
        } else {
            let value = text(a, "icon")?;
            if value.len() > 32 || !value.bytes().all(|b| b.is_ascii_lowercase()) {
                return Err(invalid("Invalid icon"));
            }
            c.execute(
                "INSERT INTO studio_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
                params![key, value],
            )?;
        }
    }
    Ok(json!({"id":sid,"created":create,"name":name,"parentId":parent}))
}

fn apply_batch(c: &Connection, a: &Value, source: &str) -> Result<Value> {
    let ids = strings(a, "assetIds", 500)?;
    let tags = if a["tags"].is_null() {
        vec![]
    } else {
        strings(a, "tags", 32)?
    };
    if tags.iter().any(|t| t.starts_with("__")) {
        return Err(invalid("Reserved tag prefix"));
    }
    let target = if a["collectionId"].is_null() {
        None
    } else {
        Some(text(a, "collectionId")?)
    };
    if target.is_none() && tags.is_empty() {
        return Err(invalid("Supply tags, collectionId, or both"));
    }
    let mut pos = 0i64;
    if let Some(s) = target {
        require_collection(c, s)?;
        pos = c.query_row(
            "SELECT COALESCE(MAX(position),-1)+1 FROM stack_assets WHERE stack_id=?",
            [s],
            |r| r.get(0),
        )?;
    }
    let mut changed = vec![];
    let t = now();
    for aid in ids {
        let before:String=c.query_row("SELECT COALESCE(user_tags,'[]') FROM assets WHERE id=? AND index_status!='missing'",[&aid],|r|r.get(0)).optional()?.ok_or_else(||invalid("Unknown or offline asset. No changes applied."))?;
        let mut current: Vec<String> = serde_json::from_str(&before)?;
        let mut added = vec![];
        for tag in &tags {
            if !current.contains(tag) {
                current.push(tag.clone());
                added.push(tag.clone())
            }
        }
        let after = serde_json::to_string(&current)?;
        if !added.is_empty() {
            c.execute(
                "UPDATE assets SET user_tags=? WHERE id=?",
                params![after, aid],
            )?;
        }
        let mut membership = None;
        if let Some(sid) = target {
            if c.execute("INSERT OR IGNORE INTO stack_assets(stack_id,asset_id,position,added_at) VALUES(?,?,?,?)",params![sid,aid,pos,t])?==1{
                membership=Some(sid);pos+=1;
            }
        }
        if membership.is_some() || !added.is_empty() {
            changed
                .push(json!({"assetId":aid,"collectionId":membership,"addedTags":added,"time":t}));
        }
    }
    let batch = if changed.is_empty() { None } else { Some(id()) };
    if let Some(b) = &batch {
        c.execute(
            "INSERT INTO studio_batches(id,created,source,changes) VALUES(?,?,?,?)",
            params![b, t, source, serde_json::to_string(&changed)?],
        )?;
    }
    Ok(
        json!({"batchId":batch,"changed":changed.len(),"preview":a["preview"].as_bool().unwrap_or(false),"changes":changed}),
    )
}
fn undo(c: &Connection, a: &Value, source: &str) -> Result<Value> {
    let bid = text(a, "batchId")?;
    let journal:String=c.query_row("SELECT changes FROM studio_batches WHERE id=? AND undone=0 AND (source=? OR ?='desktop')",params![bid,source,source],|r|r.get(0)).optional()?.ok_or_else(||invalid("Unknown or already undone batch"))?;
    let changes: Vec<Value> = serde_json::from_str(&journal)?;
    for entry in &changes {
        let aid = text(entry, "assetId")?;
        if let Some(sid) = entry["collectionId"].as_str() {
            c.execute(
                "DELETE FROM stack_assets WHERE stack_id=? AND asset_id=? AND added_at=?",
                params![sid, aid, entry["time"].as_i64()],
            )?;
        }
        if let Some(tags) = entry["addedTags"].as_array().filter(|t| !t.is_empty()) {
            let mut current: Vec<String> = serde_json::from_str(&c.query_row(
                "SELECT user_tags FROM assets WHERE id=?",
                [aid],
                |r| r.get::<_, String>(0),
            )?)?;
            current.retain(|t| !tags.iter().any(|tag| tag.as_str() == Some(t)));
            c.execute(
                "UPDATE assets SET user_tags=? WHERE id=?",
                params![serde_json::to_string(&current)?, aid],
            )?;
        }
    }
    c.execute("UPDATE studio_batches SET undone=1 WHERE id=?", [bid])?;
    Ok(json!({"undone":bid,"assets":changes.len()}))
}

pub fn execute(db: &Arc<DatabasePool>, op: &str, a: &Value, source: &str) -> Result<Value> {
    let mut c = db.get()?;
    match op {
        "dropped_folders" if source == "desktop" => {
            let folders: Vec<_> = a["paths"]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(Value::as_str)
                .filter(|p| Path::new(p).is_absolute() && Path::new(p).is_dir())
                .collect();
            return Ok(json!(folders));
        }
        "list_labels" if source == "desktop" => {
            let mut q = c.prepare("SELECT DISTINCT j.value FROM assets a, json_each(CASE WHEN json_valid(a.user_tags) THEN a.user_tags ELSE '[]' END) j WHERE a.user_tags IS NOT NULL AND a.user_tags != '[]' AND j.type='text' AND substr(j.value,1,2)!='__' ORDER BY 1 COLLATE NOCASE")?;
            let labels = q
                .query_map([], |r| r.get::<_, String>(0))?
                .collect::<rusqlite::Result<Vec<_>>>()?;
            return Ok(json!(labels));
        }
        "revision" => return Ok(json!(revision(&c)?)),
        "list_collections" => return collections(&c),
        "list_folders" => {
            let watched = PackRepository::new(db.clone()).list_watched()?;
            let paths = AssetRepository::new(db.clone()).all_active_paths()?;
            let mut roots = crate::core::tree::build(&watched, &paths);
            if let Some(path) = a["path"].as_str() {
                let mut found = None;
                while let Some(n) = roots.pop() {
                    if n.path == path {
                        found = Some(n.children);
                        break;
                    }
                    roots.extend(n.children)
                }
                roots = found.ok_or_else(|| invalid("Not an indexed directory"))?;
            }
            let rows=roots.into_iter().map(|n|json!({"name":n.name,"path":n.path,"count":n.asset_count,"hasChildren":!n.children.is_empty()})).collect::<Vec<_>>();
            return Ok(json!({"folders":rows}));
        }
        "search_assets" => {
            let limit = a["limit"].as_i64().unwrap_or(30).clamp(1, 100);
            let offset = a["offset"].as_i64().unwrap_or(0).max(0);
            let f = AssetFilters {
                query: a["query"].as_str().unwrap_or("").into(),
                path_prefix: a["folder"].as_str().map(str::to_string),
                types: vec!["sample".into()],
                collection_id: a["collectionId"].as_str().map(str::to_string),
                direct_only: a["directOnly"].as_bool().unwrap_or(false),
                tags: if a["tag"].is_string() {
                    vec![text(a, "tag")?.to_owned()]
                } else {
                    vec![]
                },
                untagged_only: a["untaggedOnly"].as_bool().unwrap_or(false),
                ..Default::default()
            };
            let repo = AssetRepository::new(db.clone());
            let rows = repo.search_raw(&f, &SortOptions::default(), limit, offset)?;
            return Ok(
                json!({"total":repo.count(&f)?,"offset":offset,"assets":rows.into_iter().map(summary).collect::<Vec<_>>()}),
            );
        }
        "get_asset_metadata" => {
            let aid = text(a, "assetId")?;
            let asset = AssetRepository::new(db.clone())
                .get_by_id(aid)?
                .ok_or_else(|| invalid("Unknown asset"))?;
            let mut out = summary(asset);
            let mut q = c.prepare("SELECT stack_id FROM stack_assets WHERE asset_id=?")?;
            out["collectionIds"] = json!(q
                .query_map([aid], |r| r.get::<_, String>(0))?
                .collect::<rusqlite::Result<Vec<_>>>()?);
            return Ok(out);
        }
        "history" if source == "desktop" => {
            let mut q=c.prepare("SELECT id,created,source,json_array_length(changes) FROM studio_batches WHERE undone=0 ORDER BY created DESC LIMIT 20")?;
            let entries=q.query_map([],|r|Ok(json!({"id":r.get::<_,String>(0)?,"created":r.get::<_,i64>(1)?,"source":r.get::<_,String>(2)?,"count":r.get::<_,i64>(3)?})))?.collect::<rusqlite::Result<Vec<_>>>()?;
            let mcp = std::env::current_exe()?.with_file_name("stack-studio-mcp");
            return Ok(json!({"history":entries,"command":mcp,"available":mcp.is_file()}));
        }
        _ => {}
    }
    let tx = c.transaction_with_behavior(TransactionBehavior::Immediate)?;
    let mut result = match op {
        "create_collection" => save_collection(&tx, a, true)?,
        "edit_collection" if source == "desktop" => save_collection(&tx, a, false)?,
        "delete_collection" if source == "desktop" => {
            let sid = text(a, "id")?;
            require_collection(&tx, sid)?;
            if tx.query_row(
                "SELECT EXISTS(SELECT 1 FROM stacks WHERE parent_id=?)",
                [sid],
                |r| r.get::<_, bool>(0),
            )? {
                return Err(invalid("请先移动或删除下级清单，音效文件不会被删除"));
            }
            tx.execute(
                "DELETE FROM studio_meta WHERE key='collection-icon:' || ?",
                [sid],
            )?;
            tx.execute("DELETE FROM stacks WHERE id=?", [sid])?;
            json!({"deleted":sid})
        }
        "remove_members" if source == "desktop" => {
            let sid = text(a, "collectionId")?;
            let mut n = 0usize;
            for aid in strings(a, "assetIds", 500)? {
                n += tx.execute(
                    "DELETE FROM stack_assets WHERE stack_id=? AND asset_id=?",
                    params![sid, aid],
                )?;
            }
            json!({"changed":n})
        }
        "organize_assets" => apply_batch(&tx, a, source)?,
        "undo_batch" => undo(&tx, a, source)?,
        _ => return Err(invalid("Unknown operation")),
    };
    if a["preview"] == true && op == "organize_assets" {
        tx.rollback()?;
        result["batchId"] = Value::Null;
    } else {
        tx.execute(
            "UPDATE studio_meta SET value=value+1 WHERE key='revision'",
            [],
        )?;
        tx.commit()?;
    }
    Ok(result)
}

#[tauri::command]
pub async fn studio_command(
    state: tauri::State<'_, AppState>,
    op: String,
    args: Value,
) -> Result<Value> {
    let db = state.db.clone();
    let dir = state.settings_path.with_file_name("splice-covers");
    tokio::task::spawn_blocking(move || {
        if matches!(op.as_str(), "browse_packs" | "search_tags" | "pack_image") {
            let conn = db.get()?;
            return crate::commands::catalog::run(&conn, &dir, &op, &args);
        }
        execute(&db, &op, &args, "desktop")
    })
    .await
    .map_err(|e| invalid(&e.to_string()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_library(test: impl FnOnce(&Arc<DatabasePool>)) {
        let dir = std::env::temp_dir().join(format!("studio-{}", id()));
        let db = DatabasePool::open(&dir.join("library.db")).unwrap();
        test(&db);
        drop(db);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn offline_folders_preserve_index_without_masking_deleted_siblings() {
        with_library(|db| {
            let c = db.get().unwrap();
            for (i, dir) in ["/FX_1%", "/FX_1%/deep", "/FX_1%2", "/FXa1"]
                .iter()
                .enumerate()
            {
                let file = format!("{dir}/Bell.wav");
                c.execute("INSERT INTO assets(id,path,filename,extension,type,index_status,created_at,updated_at,last_seen_at) VALUES(?,?,'Bell.wav','wav','sample','indexed',1,1,1)",params![i.to_string(),file]).unwrap();
            }
            let repo = AssetRepository::new(db.clone());
            c.execute("INSERT INTO watched_folders(id,path,is_active,added_at,kind) VALUES('test','/FX_1%',1,1,'pack')", []).unwrap();
            assert_eq!(repo.mark_missing_under_path("/FX_1%/Bell.wav").unwrap(), 0);
            assert_eq!(repo.mark_missing_under_path("/FX_1%").unwrap(), 0);
            assert_eq!(repo.mark_missing(2, &["/FX_1%/"]).unwrap(), 2);
            let ids: String = c.query_row(
                "SELECT group_concat(id) FROM (SELECT id FROM assets WHERE index_status='indexed' ORDER BY id)",
                [], |row| row.get(0),
            ).unwrap();
            assert_eq!(ids, "0,1");
            assert_eq!(repo.mark_missing(2, &[]).unwrap(), 2);
        });
    }

    #[test]
    fn collection_icons_survive_rename_and_support_auto_reset() {
        with_library(|db| {
            let call = |op: &str, a: Value| execute(db, op, &a, "desktop");
            let id = call("create_collection", json!({"name":"Wind","icon":"wind"})).unwrap()["id"]
                .clone();
            let icon =
                || call("list_collections", json!({})).unwrap()["collections"][0]["icon"].clone();
            assert_eq!(icon(), "wind");
            call("edit_collection", json!({"id":id,"name":"Air"})).unwrap();
            assert_eq!(icon(), "wind");
            call(
                "edit_collection",
                json!({"id":id,"name":"Air","icon":"wave"}),
            )
            .unwrap();
            assert_eq!(icon(), "wave");
            assert!(call(
                "edit_collection",
                json!({"id":id,"name":"Air","icon":"<bad>"})
            )
            .is_err());
            assert_eq!(icon(), "wave");
            call("edit_collection", json!({"id":id,"name":"Air","icon":null})).unwrap();
            assert!(icon().is_null());
        });
    }

    #[test]
    fn hierarchy_rejects_cycles_and_deleting_a_parent() {
        with_library(|db| {
            let call = |op: &str, a: Value| execute(db, op, &a, "desktop");
            let root = call("create_collection", json!({"name":"Root"})).unwrap()["id"].clone();
            let child = call("create_collection", json!({"name":"Child","parentId":root})).unwrap()
                ["id"]
                .clone();
            let leaf = call("create_collection", json!({"name":"Leaf","parentId":child})).unwrap()
                ["id"]
                .clone();
            assert!(call(
                "edit_collection",
                json!({"name":"Root","id":root,"parentId":leaf})
            )
            .is_err());
            assert!(call("delete_collection", json!({"id":root})).is_err());
            call(
                "edit_collection",
                json!({"name":"Moved","id":child,"parentId":null}),
            )
            .unwrap();
            call("delete_collection", json!({"id":root})).unwrap();
            assert_eq!(
                call("list_collections", json!({})).unwrap()["collections"]
                    .as_array()
                    .unwrap()
                    .len(),
                2
            );
        });
    }
    #[test]
    fn ranked_search_obeys_collection_and_escaped_path_boundaries() {
        with_library(|db| {
            let c = db.get().unwrap();
            for (i, dir) in ["/FX", "/FX2", "/FX/deep", "/fx"].iter().enumerate() {
                let file = format!("{dir}/Bell.wav");
                c.execute("INSERT INTO assets(id,path,filename,extension,type,index_status,created_at,updated_at,last_seen_at) VALUES(?,?,'Bell.wav','wav','sample','indexed',1,1,1)",params![i.to_string(),file]).unwrap();
                c.execute(
                    "INSERT INTO assets_fts(id,filename) VALUES(?,'Bell.wav')",
                    [i.to_string()],
                )
                .unwrap();
            }
            drop(c);
            let sid = execute(db, "create_collection", &json!({"name":"S"}), "desktop").unwrap()
                ["id"]
                .clone();
            execute(
                db,
                "organize_assets",
                &json!({"assetIds":["0","1","2","3"],"collectionId":sid}),
                "desktop",
            )
            .unwrap();
            let repo = AssetRepository::new(db.clone());
            let mut f = AssetFilters {
                collection_id: Some(sid.as_str().unwrap().to_owned()),
                query: "bell".to_string(),
                path_prefix: Some("/FX".to_string()),
                ..Default::default()
            };
            let sort = SortOptions {
                field: "relevance".to_string(),
                direction: "desc".to_string(),
            };
            assert_eq!(repo.search_raw(&f, &sort, 10, 0).unwrap().len(), 2);
            f.direct_only = true;
            assert_eq!(repo.search_raw(&f, &sort, 10, 0).unwrap().len(), 1);
            execute(
                db,
                "remove_members",
                &json!({"assetIds":["0"],"collectionId":sid}),
                "desktop",
            )
            .unwrap();
            assert_eq!(repo.count(&f).unwrap(), 0);
            f.collection_id = None;
            assert_eq!(repo.count(&f).unwrap(), 1);
        });
    }
}
