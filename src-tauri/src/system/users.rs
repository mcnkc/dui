//! Linux users and groups.

use crate::core::error::{AppError, AppResult};
use crate::security::shell::cmd;
use crate::security::validate;
use crate::ssh::{ExecOptions, ServerSession};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinuxUser {
    pub name: String,
    pub uid: u32,
    pub gid: u32,
    pub gecos: String,
    pub home: String,
    pub shell: String,
    pub system: bool,
    pub groups: Vec<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinuxGroup {
    pub name: String,
    pub gid: u32,
    pub members: Vec<String>,
}

pub fn parse(passwd: &str, group: &str) -> (Vec<LinuxUser>, Vec<LinuxGroup>) {
    let groups: Vec<LinuxGroup> = group
        .lines()
        .filter_map(|l| {
            let p: Vec<&str> = l.split(':').collect();
            if p.len() < 4 {
                return None;
            }
            Some(LinuxGroup {
                name: p[0].into(),
                gid: p[2].parse().ok()?,
                members: p[3]
                    .split(',')
                    .filter(|m| !m.is_empty())
                    .map(str::to_owned)
                    .collect(),
            })
        })
        .collect();
    let users = passwd
        .lines()
        .filter_map(|l| {
            let p: Vec<&str> = l.split(':').collect();
            if p.len() < 7 {
                return None;
            }
            let name = p[0].to_string();
            let uid: u32 = p[2].parse().ok()?;
            let gid: u32 = p[3].parse().ok()?;
            let mut gs: Vec<String> = groups
                .iter()
                .filter(|g| g.members.contains(&name) || g.gid == gid)
                .map(|g| g.name.clone())
                .collect();
            gs.dedup();
            Some(LinuxUser {
                system: uid != 0 && (uid < 1000 || uid == 65534),
                name,
                uid,
                gid,
                gecos: p[4].into(),
                home: p[5].into(),
                shell: p[6].into(),
                groups: gs,
            })
        })
        .collect();
    (users, groups)
}

pub async fn list(s: &ServerSession) -> AppResult<(Vec<LinuxUser>, Vec<LinuxGroup>)> {
    let pw = s
        .exec("getent passwd", ExecOptions::timeout(20))
        .await?
        .check()?;
    let gr = s
        .exec("getent group", ExecOptions::timeout(20))
        .await?
        .check()?;
    Ok(parse(&pw.stdout, &gr.stdout))
}

pub async fn create(
    s: &ServerSession,
    name: &str,
    shell: Option<&str>,
    create_home: bool,
    groups: &[String],
) -> AppResult<()> {
    validate::identifier("kullanıcı", name)?;
    let mut a: Vec<String> = Vec::new();
    if create_home {
        a.push("-m".into());
    }
    if let Some(sh) = shell.filter(|s| !s.is_empty()) {
        validate::remote_path(sh)?;
        a.extend(["-s".into(), sh.into()]);
    }
    if !groups.is_empty() {
        for g in groups {
            validate::identifier("grup", g)?;
        }
        a.extend(["-G".into(), groups.join(",")]);
    }
    a.push(name.into());
    s.exec_privileged(&cmd("useradd", &a), ExecOptions::timeout(60))
        .await?
        .check()?;
    Ok(())
}

pub async fn delete(s: &ServerSession, name: &str, remove_home: bool) -> AppResult<()> {
    validate::identifier("kullanıcı", name)?;
    if name == "root" || name == s.username {
        return Err(AppError::Validation(
            "root veya bağlı olduğunuz kullanıcı silinemez".into(),
        ));
    }
    let mut a = vec![];
    if remove_home {
        a.push("-r");
    }
    a.push(name);
    s.exec_privileged(&cmd("userdel", &a), ExecOptions::timeout(60))
        .await?
        .check()?;
    Ok(())
}

pub async fn add_to_group(s: &ServerSession, user: &str, group: &str) -> AppResult<()> {
    validate::identifier("kullanıcı", user)?;
    validate::identifier("grup", group)?;
    s.exec_privileged(
        &cmd("usermod", &["-aG", group, user]),
        ExecOptions::timeout(60),
    )
    .await?
    .check()?;
    Ok(())
}

pub async fn create_group(s: &ServerSession, name: &str) -> AppResult<()> {
    validate::identifier("grup", name)?;
    s.exec_privileged(&cmd("groupadd", &[name]), ExecOptions::timeout(60))
        .await?
        .check()?;
    Ok(())
}

#[cfg(test)]
mod tests {
    #[test]
    fn parses() {
        let (u, g) = super::parse("root:x:0:0:root:/root:/bin/bash\ndeploy:x:1000:1000::/home/deploy:/bin/bash\nwww-data:x:33:33::/var/www:/usr/sbin/nologin\n", "root:x:0:\nsudo:x:27:deploy\ndeploy:x:1000:\n");
        assert_eq!(u.len(), 3);
        assert!(!u[0].system);
        assert!(u[2].system);
        assert!(u[1].groups.contains(&"sudo".to_string()));
        assert_eq!(g.len(), 3);
    }
}
