use crate::core::error::AppResult;
use crate::models::{now, KnownHost};
use rusqlite::{params, Connection};

pub fn for_host(c: &Connection, host: &str, port: u16) -> AppResult<Vec<KnownHost>> {
    let mut st = c.prepare(
        "SELECT host,port,key_type,fingerprint,public_key,added_at FROM known_hosts WHERE host=?1 AND port=?2",
    )?;
    let rows = st
        .query_map(params![host, port as i64], |r| {
            Ok(KnownHost {
                host: r.get(0)?,
                port: r.get::<_, i64>(1)? as u16,
                key_type: r.get(2)?,
                fingerprint: r.get(3)?,
                public_key: r.get(4)?,
                added_at: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn list(c: &Connection) -> AppResult<Vec<KnownHost>> {
    let mut st = c.prepare(
        "SELECT host,port,key_type,fingerprint,public_key,added_at FROM known_hosts ORDER BY host",
    )?;
    let rows = st
        .query_map([], |r| {
            Ok(KnownHost {
                host: r.get(0)?,
                port: r.get::<_, i64>(1)? as u16,
                key_type: r.get(2)?,
                fingerprint: r.get(3)?,
                public_key: r.get(4)?,
                added_at: r.get(5)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Trust a host key. Replaces any key of the same type for that host (explicit user decision).
pub fn trust(
    c: &Connection,
    host: &str,
    port: u16,
    key_type: &str,
    fingerprint: &str,
    public_key: &str,
) -> AppResult<()> {
    c.execute(
        "INSERT INTO known_hosts (host,port,key_type,fingerprint,public_key,added_at) VALUES (?1,?2,?3,?4,?5,?6)
         ON CONFLICT(host,port,key_type) DO UPDATE SET fingerprint=excluded.fingerprint, public_key=excluded.public_key, added_at=excluded.added_at",
        params![host, port as i64, key_type, fingerprint, public_key, now()],
    )?;
    Ok(())
}

pub fn remove(c: &Connection, host: &str, port: u16) -> AppResult<()> {
    c.execute(
        "DELETE FROM known_hosts WHERE host=?1 AND port=?2",
        params![host, port as i64],
    )?;
    Ok(())
}
