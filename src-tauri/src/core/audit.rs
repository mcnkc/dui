//! Audit trail. Every remote-modifying action is recorded here. Callers must never
//! pass secrets in `detail`.

use crate::core::events::{SharedEmitter, ACTIVITY_EVENT};
use crate::database::repo::activity::{self, NewActivity};
use crate::database::Db;

pub struct Audit<'a> {
    pub server_id: Option<&'a str>,
    pub category: &'a str,
    pub action: &'a str,
    pub detail: Option<&'a str>,
    pub status: &'a str,
    pub actor: &'a str,
}

pub fn record(db: &Db, emitter: &SharedEmitter, a: Audit) {
    let res = db.with(|c| {
        activity::insert(
            c,
            NewActivity {
                server_id: a.server_id,
                category: a.category,
                action: a.action,
                detail: a.detail,
                status: a.status,
                actor: a.actor,
            },
        )
    });
    match res {
        Ok(id) => emitter.emit(ACTIVITY_EVENT, serde_json::json!({ "id": id })),
        Err(e) => log::error!("etkinlik kaydedilemedi: {e}"),
    }
}
