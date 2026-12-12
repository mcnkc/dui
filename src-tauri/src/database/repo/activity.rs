use crate::core::error::AppResult;
use crate::models::{now, ActivityEntry};
use rusqlite::{params, Connection};

pub struct NewActivity<'a> {
    pub server_id: Option<&'a str>,
    pub category: &'a str,
    pub action: &'a str,
    pub detail: Option<&'a str>,
    pub status: &'a str,
    pub actor: &'a str,
}

pub fn insert(c: &Connection, a: NewActivity) -> AppResult<i64> {
    c.execute(
        "INSERT INTO activity (ts,server_id,category,action,detail,status,actor) VALUES (?1,?2,?3,?4,?5,?6,?7)",
        params![now(), a.server_id, a.category, a.action, a.detail, a.status, a.actor],
    )?;
    Ok(c.last_insert_rowid())
}

pub fn list(
    c: &Connection,
    server_id: Option<&str>,
    category: Option<&str>,
    limit: u32,
) -> AppResult<Vec<ActivityEntry>> {
    let mut st = c.prepare(
        "SELECT id,ts,server_id,category,action,detail,status,actor FROM activity
         WHERE (?1 IS NULL OR server_id=?1) AND (?2 IS NULL OR category=?2)
         ORDER BY id DESC LIMIT ?3",
    )?;
    let rows = st
        .query_map(params![server_id, category, limit as i64], |r| {
            Ok(ActivityEntry {
                id: r.get(0)?,
                ts: r.get(1)?,
                server_id: r.get(2)?,
                category: r.get(3)?,
                action: r.get(4)?,
                detail: r.get(5)?,
                status: r.get(6)?,
                actor: r.get(7)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn clear(c: &Connection) -> AppResult<()> {
    c.execute("DELETE FROM activity", [])?;
    Ok(())
}
