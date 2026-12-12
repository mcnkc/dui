//! Minimal OpenSSH client config (~/.ssh/config) parser for importing server profiles.

use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ImportedHost {
    pub alias: String,
    pub host: String,
    pub port: u16,
    pub user: Option<String>,
    pub identity_file: Option<String>,
}

pub fn parse(text: &str) -> Vec<ImportedHost> {
    let mut out: Vec<ImportedHost> = Vec::new();
    let mut current: Vec<ImportedHost> = Vec::new();
    let flush = |cur: &mut Vec<ImportedHost>, out: &mut Vec<ImportedHost>| out.append(cur);
    for line in text.lines() {
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let (key, value) = match line.split_once(|c: char| c.is_whitespace() || c == '=') {
            Some((k, v)) => (
                k.trim().to_ascii_lowercase(),
                v.trim()
                    .trim_start_matches('=')
                    .trim()
                    .trim_matches('"')
                    .to_string(),
            ),
            None => continue,
        };
        match key.as_str() {
            "host" => {
                flush(&mut current, &mut out);
                for alias in value.split_whitespace() {
                    if alias.contains('*') || alias.contains('?') || alias.starts_with('!') {
                        continue;
                    }
                    current.push(ImportedHost {
                        alias: alias.into(),
                        host: alias.into(),
                        port: 22,
                        user: None,
                        identity_file: None,
                    });
                }
            }
            "match" => flush(&mut current, &mut out),
            "hostname" => current.iter_mut().for_each(|h| h.host = value.clone()),
            "port" => {
                if let Ok(p) = value.parse() {
                    current.iter_mut().for_each(|h| h.port = p)
                }
            }
            "user" => current
                .iter_mut()
                .for_each(|h| h.user = Some(value.clone())),
            "identityfile" => current.iter_mut().for_each(|h| {
                if h.identity_file.is_none() {
                    h.identity_file = Some(value.clone())
                }
            }),
            _ => {}
        }
    }
    flush(&mut current, &mut out);
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_hosts() {
        let cfg = "Host *\n  User x\n\nHost web web2\n  HostName 10.0.0.5\n  Port 2222\n  User deploy\n  IdentityFile ~/.ssh/id_ed25519\n\nHost db\n  HostName=db.local\n";
        let h = parse(cfg);
        assert_eq!(h.len(), 3);
        assert_eq!(h[0].alias, "web");
        assert_eq!(h[0].host, "10.0.0.5");
        assert_eq!(h[0].port, 2222);
        assert_eq!(h[1].user.as_deref(), Some("deploy"));
        assert_eq!(h[2].host, "db.local");
        assert_eq!(h[2].port, 22);
    }
}
