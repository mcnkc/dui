use crate::core::error::AppResult;
use crate::models::{new_id, now, TunnelConfig, TunnelKind};
use rusqlite::{params, Connection, OptionalExtension, Row};

const COLS: &str =
    "id,server_id,name,kind,bind_host,bind_port,dest_host,dest_port,auto_start,created_at";

fn map(r: &Row) -> rusqlite::Result<TunnelConfig> {
    Ok(TunnelConfig {
        id: r.get(0)?,
        server_id: r.get(1)?,
        name: r.get(2)?,
        kind: TunnelKind::parse(&r.get::<_, String>(3)?),
        bind_host: r.get(4)?,
        bind_port: r.get::<_, i64>(5)? as u16,
        dest_host: r.get(6)?,
        dest_port: r.get::<_, Option<i64>>(7)?.map(|p| p as u16),
        auto_start: r.get::<_, i64>(8)? != 0,
        created_at: r.get(9)?,
    })
}

pub fn list(c: &Connection, server_id: &str) -> AppResult<Vec<TunnelConfig>> {
    let mut st = c.prepare(&format!(
        "SELECT {COLS} FROM tunnels WHERE server_id=?1 ORDER BY name"
    ))?;
    let rows = st
        .query_map([server_id], map)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get(c: &Connection, id: &str) -> AppResult<Option<TunnelConfig>> {
    Ok(c.query_row(
        &format!("SELECT {COLS} FROM tunnels WHERE id=?1"),
        [id],
        map,
    )
    .optional()?)
}

pub fn upsert(c: &Connection, t: &TunnelConfig) -> AppResult<String> {
    let id = if t.id.is_empty() {
        new_id()
    } else {
        t.id.clone()
    };
    c.execute(
        &format!("INSERT INTO tunnels ({COLS}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, kind=excluded.kind, bind_host=excluded.bind_host,
         bind_port=excluded.bind_port, dest_host=excluded.dest_host, dest_port=excluded.dest_port, auto_start=excluded.auto_start"),
        params![
            id,
            t.server_id,
            t.name,
            t.kind.as_str(),
            t.bind_host,
            t.bind_port as i64,
            t.dest_host,
            t.dest_port.map(|p| p as i64),
            t.auto_start as i64,
            now()
        ],
    )?;
    Ok(id)
}

pub fn delete(c: &Connection, id: &str) -> AppResult<()> {
    c.execute("DELETE FROM tunnels WHERE id=?1", [id])?;
    Ok(())
}
