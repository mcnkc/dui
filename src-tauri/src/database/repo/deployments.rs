use crate::core::error::{AppError, AppResult};
use crate::models::{new_id, now, Deployment, DeploymentRun};
use rusqlite::{params, Connection, OptionalExtension, Row};

const COLS: &str = "id,server_id,name,repo_url,branch,directory,install_cmd,build_cmd,pm2_name,env,health_url,keep_releases,created_at,updated_at,layout";

fn map(r: &Row) -> rusqlite::Result<Deployment> {
    let env: String = r.get(9)?;
    Ok(Deployment {
        id: r.get(0)?,
        server_id: r.get(1)?,
        name: r.get(2)?,
        repo_url: r.get(3)?,
        branch: r.get(4)?,
        directory: r.get(5)?,
        install_cmd: r.get(6)?,
        build_cmd: r.get(7)?,
        pm2_name: r.get(8)?,
        env: serde_json::from_str(&env).unwrap_or_default(),
        health_url: r.get(10)?,
        keep_releases: r.get::<_, i64>(11)? as u32,
        created_at: r.get(12)?,
        updated_at: r.get(13)?,
        layout: r.get(14)?,
    })
}

pub fn list(c: &Connection, server_id: &str) -> AppResult<Vec<Deployment>> {
    let mut st = c.prepare(&format!(
        "SELECT {COLS} FROM deployments WHERE server_id=?1 ORDER BY name"
    ))?;
    let rows = st
        .query_map([server_id], map)?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

pub fn get(c: &Connection, id: &str) -> AppResult<Deployment> {
    c.query_row(
        &format!("SELECT {COLS} FROM deployments WHERE id=?1"),
        [id],
        map,
    )
    .optional()?
    .ok_or_else(|| AppError::NotFound(format!("dağıtım {id}")))
}

/// Insert or update a deployment. `layout` is only written on insert: an existing
/// deployment never switches layout (an in-place checkout is not converted automatically).
pub fn upsert(c: &Connection, d: &Deployment) -> AppResult<String> {
    let id = if d.id.is_empty() {
        new_id()
    } else {
        d.id.clone()
    };
    let ts = now();
    c.execute(
        &format!("INSERT INTO deployments ({COLS}) VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?13,?14)
         ON CONFLICT(id) DO UPDATE SET name=excluded.name, repo_url=excluded.repo_url, branch=excluded.branch,
         directory=excluded.directory, install_cmd=excluded.install_cmd, build_cmd=excluded.build_cmd,
         pm2_name=excluded.pm2_name, env=excluded.env, health_url=excluded.health_url,
         keep_releases=excluded.keep_releases, updated_at=excluded.updated_at"),
        params![
            id,
            d.server_id,
            d.name,
            d.repo_url,
            d.branch,
            d.directory,
            d.install_cmd,
            d.build_cmd,
            d.pm2_name,
            serde_json::to_string(&d.env)?,
            d.health_url,
            d.keep_releases as i64,
            ts,
            d.layout
        ],
    )?;
    Ok(id)
}

pub fn delete(c: &Connection, id: &str) -> AppResult<()> {
    c.execute("DELETE FROM deployments WHERE id=?1", [id])?;
    Ok(())
}

pub fn start_run(c: &Connection, deployment_id: &str) -> AppResult<String> {
    let id = new_id();
    c.execute(
        "INSERT INTO deployment_runs (id,deployment_id,started_at,status,log) VALUES (?1,?2,?3,'running','')",
        params![id, deployment_id, now()],
    )?;
    Ok(id)
}

pub fn append_log(c: &Connection, run_id: &str, text: &str) -> AppResult<()> {
    c.execute(
        "UPDATE deployment_runs SET log = log || ?2 WHERE id=?1",
        params![run_id, text],
    )?;
    Ok(())
}

pub fn finish_run(
    c: &Connection,
    run_id: &str,
    status: &str,
    commit: Option<&str>,
) -> AppResult<()> {
    c.execute(
        "UPDATE deployment_runs SET status=?2, commit_hash=COALESCE(?3, commit_hash), finished_at=?4 WHERE id=?1",
        params![run_id, status, commit, now()],
    )?;
    Ok(())
}

pub fn runs(c: &Connection, deployment_id: &str, limit: u32) -> AppResult<Vec<DeploymentRun>> {
    let mut st = c.prepare(
        "SELECT id,deployment_id,started_at,finished_at,status,commit_hash,log FROM deployment_runs
         WHERE deployment_id=?1 ORDER BY started_at DESC LIMIT ?2",
    )?;
    let rows = st
        .query_map(params![deployment_id, limit as i64], |r| {
            Ok(DeploymentRun {
                id: r.get(0)?,
                deployment_id: r.get(1)?,
                started_at: r.get(2)?,
                finished_at: r.get(3)?,
                status: r.get(4)?,
                commit_hash: r.get(5)?,
                log: r.get(6)?,
            })
        })?
        .collect::<Result<Vec<_>, _>>()?;
    Ok(rows)
}

/// Mark runs left in `running` state by a crash as failed.
pub fn fail_stale_runs(c: &Connection) -> AppResult<()> {
    c.execute(
        "UPDATE deployment_runs SET status='interrupted', finished_at=?1 WHERE status='running'",
        [now()],
    )?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::Db;

    fn dep(server_id: &str, layout: &str) -> Deployment {
        Deployment {
            id: String::new(),
            server_id: server_id.into(),
            name: "api".into(),
            repo_url: "https://x/y.git".into(),
            branch: "main".into(),
            directory: "/srv/api".into(),
            install_cmd: None,
            build_cmd: None,
            pm2_name: None,
            env: Default::default(),
            health_url: None,
            keep_releases: 3,
            layout: layout.into(),
            created_at: String::new(),
            updated_at: String::new(),
        }
    }

    #[test]
    fn layout_defaults_and_is_immutable() {
        let db = Db::open_in_memory().unwrap();
        db.with(|c| {
            c.execute_batch(
                "INSERT INTO servers (id,name,host,username,auth_type,created_at,updated_at)
                 VALUES ('s','web','h','u','password','t','t');
                 INSERT INTO deployments (id,server_id,name,repo_url,branch,directory,created_at,updated_at)
                 VALUES ('legacy','s','old','https://x/y.git','main','/srv/old','t','t');",
            )?;
            Ok(())
        })
        .unwrap();
        // Rows that existed before the v3 migration are in-place deployments.
        assert_eq!(db.with(|c| get(c, "legacy")).unwrap().layout, "inplace");

        let id = db.with(|c| upsert(c, &dep("s", "releases"))).unwrap();
        assert_eq!(db.with(|c| get(c, &id)).unwrap().layout, "releases");
        // An update never changes the layout.
        let mut d = db.with(|c| get(c, "legacy")).unwrap();
        d.layout = "releases".into();
        d.keep_releases = 5;
        db.with(|c| upsert(c, &d)).unwrap();
        let d = db.with(|c| get(c, "legacy")).unwrap();
        assert_eq!((d.layout.as_str(), d.keep_releases), ("inplace", 5));
    }
}
