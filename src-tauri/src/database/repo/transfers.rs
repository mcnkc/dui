use crate::core::error::AppResult;
use crate::models::{now, TransferRecord};
use rusqlite::{params, Connection};

pub fn insert(c: &Connection, t: &TransferRecord) -> AppResult<()> {
    c.execute(
        "INSERT INTO transfers (id,server_id,direction,local_path,remote_path,size,status,error,started_at,finished_at)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)",
        params![t.id, t.server_id, t.direction, t.local_path, t.remote_path, t.size as i64, t.status, t.error, t.started_at, t.finished_at],
    )?;
    Ok(())
}

pub fn finish(
    c: &Connection,
    id: &str,
    status: &str,
    size: u64,
    error: Option<&str>,
) -> AppResult<()> {
    c.execute(
        "UPDATE transfers SET status=?2, size=?3, error=?4, finished_at=?5 WHERE id=?1",
        params![id, status, size as i64, error, now()],
    )?;
    Ok(())
}

pub fn list(c: &Connection, server_id: Option<&str>, limit: u32) -> AppResult<Vec<TransferRecord>> {
    let mut st = c.prepare(
        "SELECT id,server_id,direction,local_path,remote_path,size,status,error,started_at,finished_at FROM transfers
         WHERE ?1 IS NULL OR server_id=?1 ORDER BY started_at DESC LIMIT ?2",
    )?;
    let rows = st
        .query_map(params![server_id, limit as i64], |r| {
            Ok(TransferRecord {
                id: r.get(0)?,
                server_id: r.get(1)?,
                direction: r.get(2)?,
                local_path: r.get(3)?,
                remote_path: r.get(4)?,
                size: r.get::<_, i64>(5)? as u64,
                status: r.get(6)?,
                error: r.get(7)?,
                started_at: r.get(8)?,
                finished_at: r.get(9)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn clear(c: &Connection) -> AppResult<()> {
    c.execute("DELETE FROM transfers WHERE status != 'running'", [])?;
    Ok(())
}
