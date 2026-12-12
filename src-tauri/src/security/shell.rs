//! Safe construction of remote shell commands.
//!
//! SSH `exec` hands a single string to the remote user's shell, so every dynamic
//! argument must be quoted. We use POSIX single quotes, which disable all expansion.

/// Quote a single argument for a POSIX shell.
pub fn quote(arg: &str) -> String {
    if !arg.is_empty()
        && arg
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"-_./=:,@%+".contains(&b))
    {
        return arg.to_string();
    }
    let mut out = String::with_capacity(arg.len() + 2);
    out.push('\'');
    for ch in arg.chars() {
        if ch == '\'' {
            out.push_str("'\\''");
        } else {
            out.push(ch);
        }
    }
    out.push('\'');
    out
}

/// Build a command line from a program and arguments, quoting each argument.
pub fn cmd<S: AsRef<str>>(program: &str, args: &[S]) -> String {
    let mut s = quote(program);
    for a in args {
        s.push(' ');
        s.push_str(&quote(a.as_ref()));
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_args_unquoted() {
        assert_eq!(quote("/var/www"), "/var/www");
        assert_eq!(quote("nginx.service"), "nginx.service");
    }

    #[test]
    fn dangerous_chars_quoted() {
        assert_eq!(quote("a b"), "'a b'");
        assert_eq!(quote("$(rm -rf /)"), "'$(rm -rf /)'");
        assert_eq!(quote("it's"), "'it'\\''s'");
        assert_eq!(quote(""), "''");
        assert_eq!(quote("a;b"), "'a;b'");
    }

    #[test]
    fn cmd_builds_line() {
        assert_eq!(cmd("ls", &["-la", "/tmp/my dir"]), "ls -la '/tmp/my dir'");
    }
}
