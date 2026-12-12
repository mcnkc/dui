use crate::core::error::{AppError, AppResult};
use crate::models::{new_id, now, AiMode, AuthType, ServerInput, ServerProfile};
use rusqlite::{params, Connection, OptionalExtension, Row};

const COLS: &str = "id,name,host,port,username,auth_type,key_path,group_name,tags,favorite,environment,ai_mode,auto_reconnect,created_at,updated_at,last_connected_at";

fn map(r: &Row) -> rusqlite::Result<ServerProfile> {
    let tags: String = r.get(8)?;
    Ok(ServerProfile {
        id: r.get(0)?,
        name: r.get(1)?,
        host: r.get(2)?,
        port: r.get::<_, i64>(3)? as u16,
        username: r.get(4)?,
        auth_type: AuthType::parse(&r.get::<_, String>(5)?),
        key_path: r.get(6)?,
        group_name: r.get(7)?,
        tags: serde_json::from_str(&tags).unwrap_or_default(),
        favorite: r.get::<_, i64>(9)? != 0,
        environment: r.get(10)?,
        ai_mode: AiMode::parse(&r.get::<_, String>(11)?),
        auto_reconnect: r.get::<_, i64>(12)? != 0,
        created_at: r.get(13)?,
        updated_at: r.get(14)?,
        last_connected_at: r.get(15)?,
        has_secret: false,
    })
}

pub fn list(c: &Connection) -> AppResult<Vec<ServerProfile>> {
    let mut st = c.prepare(&format!(
        "SELECT {COLS} FROM servers ORDER BY favorite DESC, group_name, name COLLATE NOCASE"
    ))?;
    let rows = st.query_map([], map)?.collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get(c: &Connection, id: &str) -> AppResult<ServerProfile> {
    c.query_row(
        &format!("SELECT {COLS} FROM servers WHERE id=?1"),
        [id],
        map,
    )
    .optional()?
    .ok_or_else(|| AppError::NotFound(format!("sunucu {id}")))
}

pub fn validate(input: &ServerInput) -> AppResult<()> {
    if input.name.trim().is_empty() {
        return Err(AppError::Validation("Sunucu adı boş olamaz".into()));
    }
    crate::security::validate::host(&input.host)?;
    crate::security::validate::username(&input.username)?;
    if input.port == 0 {
        return Err(AppError::Validation(
            "Port 1-65535 aralığında olmalı".into(),
        ));
    }
    if input.auth_type == AuthType::Key && input.key_path.as_deref().unwrap_or("").trim().is_empty()
    {
        return Err(AppError::Validation(
            "Anahtar kimlik doğrulaması için anahtar dosyası gerekli".into(),
        ));
    }
    Ok(())
}

pub fn insert(c: &Connection, input: &ServerInput) -> AppResult<String> {
    validate(input)?;
    let id = new_id();
    let ts = now();
    c.execute(
        &format!("INSERT INTO servers ({COLS}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14,?15,NULL)"),
        params![
            id,
            input.name.trim(),
            input.host.trim(),
            input.port as i64,
            input.username.trim(),
            input.auth_type.as_str(),
            input.key_path,
            input.group_name,
            serde_json::to_string(&input.tags)?,
            input.favorite as i64,
            input.environment,
            input.ai_mode.unwrap_or(AiMode::Ask).as_str(),
            input.auto_reconnect.unwrap_or(true) as i64,
            ts,
            ts
        ],
    )?;
    Ok(id)
}

pub fn update(c: &Connection, id: &str, input: &ServerInput) -> AppResult<()> {
    validate(input)?;
    let existing = get(c, id)?;
    let n = c.execute(
        "UPDATE servers SET name=?2,host=?3,port=?4,username=?5,auth_type=?6,key_path=?7,group_name=?8,tags=?9,favorite=?10,environment=?11,ai_mode=?12,auto_reconnect=?13,updated_at=?14 WHERE id=?1",
        params![
            id,
            input.name.trim(),
            input.host.trim(),
            input.port as i64,
            input.username.trim(),
            input.auth_type.as_str(),
            input.key_path,
            input.group_name,
            serde_json::to_string(&input.tags)?,
            input.favorite as i64,
            input.environment,
            input.ai_mode.unwrap_or(existing.ai_mode).as_str(),
            input.auto_reconnect.unwrap_or(existing.auto_reconnect) as i64,
            now()
        ],
    )?;
    if n == 0 {
        return Err(AppError::NotFound(format!("sunucu {id}")));
    }
    Ok(())
}

pub fn set_ai_mode(c: &Connection, id: &str, mode: AiMode) -> AppResult<()> {
    c.execute(
        "UPDATE servers SET ai_mode=?2, updated_at=?3 WHERE id=?1",
        params![id, mode.as_str(), now()],
    )?;
    Ok(())
}

pub fn set_favorite(c: &Connection, id: &str, fav: bool) -> AppResult<()> {
    c.execute(
        "UPDATE servers SET favorite=?2 WHERE id=?1",
        params![id, fav as i64],
    )?;
    Ok(())
}

pub fn touch_connected(c: &Connection, id: &str) -> AppResult<()> {
    c.execute(
        "UPDATE servers SET last_connected_at=?2 WHERE id=?1",
        params![id, now()],
    )?;
    Ok(())
}

pub fn delete(c: &Connection, id: &str) -> AppResult<()> {
    c.execute("DELETE FROM servers WHERE id=?1", [id])?;
    Ok(())
}
