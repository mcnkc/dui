use crate::core::error::{AppError, AppResult};
use crate::models::{new_id, now, Snippet};
use rusqlite::{params, Connection};

pub fn list(c: &Connection, server_id: Option<&str>) -> AppResult<Vec<Snippet>> {
    let mut st = c.prepare(
        "SELECT id,name,command,server_id,favorite,created_at FROM snippets
         WHERE server_id IS NULL OR ?1 IS NULL OR server_id=?1 ORDER BY favorite DESC, name COLLATE NOCASE",
    )?;
    let rows = st
        .query_map([server_id], |r| {
            Ok(Snippet {
                id: r.get(0)?,
                name: r.get(1)?,
                command: r.get(2)?,
                server_id: r.get(3)?,
                favorite: r.get::<_, i64>(4)? != 0,
                created_at: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn upsert(
    c: &Connection,
    id: Option<&str>,
    name: &str,
    command: &str,
    server_id: Option<&str>,
    favorite: bool,
) -> AppResult<String> {
    if name.trim().is_empty() || command.trim().is_empty() {
        return Err(AppError::Validation("Ad ve komut gerekli".into()));
    }
    let id = id.map(str::to_owned).unwrap_or_else(new_id);
    c.execute(
        "INSERT INTO snippets (id,name,command,server_id,favorite,created_at) VALUES (?1,?2,?3,?4,?5,?6)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, command=excluded.command, server_id=excluded.server_id, favorite=excluded.favorite",
        params![id, name.trim(), command, server_id, favorite as i64, now()],
    )?;
    Ok(id)
}

pub fn delete(c: &Connection, id: &str) -> AppResult<()> {
    c.execute("DELETE FROM snippets WHERE id=?1", [id])?;
    Ok(())
}
