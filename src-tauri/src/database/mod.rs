//! SQLite persistence. Holds only non-sensitive data; secrets live in the OS credential store.

mod migrations;
pub mod repo;

use crate::core::error::AppResult;
use rusqlite::Connection;
use std::path::Path;
use std::sync::Mutex;

pub struct Db {
    conn: Mutex<Connection>,
}

impl Db {
    pub fn open(path: &Path) -> AppResult<Self> {
        let conn = Connection::open(path)?;
        Self::init(conn)
    }

    pub fn open_in_memory() -> AppResult<Self> {
        Self::init(Connection::open_in_memory()?)
    }

    fn init(conn: Connection) -> AppResult<Self> {
        conn.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
        )?;
        migrations::run(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    /// Run a closure with exclusive access to the connection.
    pub fn with<T>(&self, f: impl FnOnce(&Connection) -> AppResult<T>) -> AppResult<T> {
        let guard = self
            .conn
            .lock()
            .map_err(|_| crate::core::error::AppError::Db("kilit zehirlendi".into()))?;
        f(&guard)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::database::repo::{activity, ai, deployments, hosts, servers, settings};
    use crate::models::{AuthType, ServerInput};

    fn input() -> ServerInput {
        ServerInput {
            name: "web".into(),
            host: "10.0.0.5".into(),
            port: 22,
            username: "deploy".into(),
            auth_type: AuthType::Password,
            key_path: None,
            group_name: Some("prod".into()),
            tags: vec!["a".into()],
            favorite: false,
            environment: None,
            ai_mode: None,
            auto_reconnect: None,
            secret: None,
        }
    }

    #[test]
    fn server_crud_and_validation() {
        let db = Db::open_in_memory().unwrap();
        let id = db.with(|c| servers::insert(c, &input())).unwrap();
        let s = db.with(|c| servers::get(c, &id)).unwrap();
        assert_eq!(s.username, "deploy");
        assert_eq!(s.tags, vec!["a".to_string()]);
        assert!(s.auto_reconnect);
        let bad = ServerInput {
            host: "a b;c".into(),
            ..input()
        };
        assert!(db.with(|c| servers::insert(c, &bad)).is_err());
        db.with(|c| servers::delete(c, &id)).unwrap();
        assert!(db.with(|c| servers::get(c, &id)).is_err());
    }

    #[test]
    fn known_hosts_trust_replaces_same_type() {
        let db = Db::open_in_memory().unwrap();
        db.with(|c| hosts::trust(c, "h", 22, "ssh-ed25519", "SHA256:a", "pk"))
            .unwrap();
        db.with(|c| hosts::trust(c, "h", 22, "ssh-ed25519", "SHA256:b", "pk"))
            .unwrap();
        let k = db.with(|c| hosts::for_host(c, "h", 22)).unwrap();
        assert_eq!(k.len(), 1);
        assert_eq!(k[0].fingerprint, "SHA256:b");
    }

    #[test]
    fn settings_activity_conversations() {
        let db = Db::open_in_memory().unwrap();
        db.with(|c| settings::set(c, "x", &serde_json::json!(3)))
            .unwrap();
        assert_eq!(
            db.with(|c| settings::get(c, "x")).unwrap(),
            Some(serde_json::json!(3))
        );
        db.with(|c| {
            activity::insert(
                c,
                activity::NewActivity {
                    server_id: None,
                    category: "c",
                    action: "a",
                    detail: None,
                    status: "ok",
                    actor: "user",
                },
            )
        })
        .unwrap();
        assert_eq!(
            db.with(|c| activity::list(c, None, None, 10))
                .unwrap()
                .len(),
            1
        );
        db.with(|c| ai::create(c, "conv", None, "t")).unwrap();
        db.with(|c| ai::add_message(c, "conv", "user", &serde_json::json!({"role":"user"})))
            .unwrap();
        assert_eq!(db.with(|c| ai::messages(c, "conv")).unwrap().len(), 1);
        db.with(|c| ai::delete(c, "conv")).unwrap();
        assert_eq!(db.with(|c| ai::messages(c, "conv")).unwrap().len(), 0);
    }

    #[test]
    fn stale_deploy_runs_marked_interrupted() {
        let db = Db::open_in_memory().unwrap();
        let sid = db.with(|c| servers::insert(c, &input())).unwrap();
        let d = crate::models::Deployment {
            id: String::new(),
            server_id: sid,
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
            layout: "releases".into(),
            created_at: String::new(),
            updated_at: String::new(),
        };
        let did = db.with(|c| deployments::upsert(c, &d)).unwrap();
        db.with(|c| deployments::start_run(c, &did)).unwrap();
        db.with(deployments::fail_stale_runs).unwrap();
        assert_eq!(
            db.with(|c| deployments::runs(c, &did, 5)).unwrap()[0].status,
            "interrupted"
        );
    }
}
