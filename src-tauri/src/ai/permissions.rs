//! Permission Manager: maps (mode, risk) to an execution decision. Pure and unit-tested.

use crate::models::AiMode;
use crate::security::risk::Risk;
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Decision {
    /// Run without asking.
    Auto,
    /// Ask the user to approve.
    Approve,
    /// Ask the user to approve and type the server name.
    Confirm,
    /// Manual mode: the user triggers the step.
    Manual,
    /// Refuse.
    Block,
}

pub fn decide(mode: AiMode, risk: Risk) -> Decision {
    if risk == Risk::Blocked {
        return Decision::Block;
    }
    if risk == Risk::Critical {
        return if mode == AiMode::Manual {
            Decision::Manual
        } else {
            Decision::Confirm
        };
    }
    match mode {
        AiMode::Manual => Decision::Manual,
        AiMode::Ask => {
            if risk == Risk::ReadOnly {
                Decision::Auto
            } else {
                Decision::Approve
            }
        }
        AiMode::Smart => match risk {
            Risk::ReadOnly | Risk::Low => Decision::Auto,
            _ => Decision::Approve,
        },
        // Provisional: the caller requires a passing safety review for anything that is
        // not read-only, and falls back to Approve when there is none.
        AiMode::Auto => Decision::Auto,
    }
}

/// Does the user's message ask to approve every step ("hepsini onayla", "sormadan yap")?
/// Mirrors the composer's check, so a stray UI flag alone cannot switch approvals off.
pub fn asks_to_approve_all(text: &str) -> bool {
    const PHRASES: &[&str] = &[
        "hepsini onayla",
        "tümünü onayla",
        "tumunu onayla",
        "her şeyi onayla",
        "herşeyi onayla",
        "her seyi onayla",
        "herseyi onayla",
        "bütün adımları onayla",
        "tüm adımları onayla",
        "onay sorma",
        "onay isteme",
        "onay beklemeden",
        "sormadan yap",
        "sormadan çalıştır",
        "sormadan uygula",
        "onaysız yap",
        "onaysız çalıştır",
        "onaysız uygula",
        "approve all",
        "approve everything",
    ];
    // Turkish casing: İ → i and I → ı (plain to_lowercase gives "i̇" and "i").
    let t: String = text
        .chars()
        .map(|c| match c {
            'İ' => 'i',
            'I' => 'ı',
            c => c,
        })
        .collect::<String>()
        .to_lowercase();
    let t = t.split_whitespace().collect::<Vec<_>>().join(" ");
    PHRASES.iter().any(|p| t.contains(p))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matrix() {
        assert_eq!(decide(AiMode::Ask, Risk::ReadOnly), Decision::Auto);
        assert_eq!(decide(AiMode::Ask, Risk::Low), Decision::Approve);
        assert_eq!(decide(AiMode::Smart, Risk::Low), Decision::Auto);
        assert_eq!(decide(AiMode::Smart, Risk::Medium), Decision::Approve);
        assert_eq!(decide(AiMode::Smart, Risk::Critical), Decision::Confirm);
        assert_eq!(decide(AiMode::Manual, Risk::ReadOnly), Decision::Manual);
        assert_eq!(decide(AiMode::Manual, Risk::Critical), Decision::Manual);
        assert_eq!(decide(AiMode::Auto, Risk::High), Decision::Auto);
        assert_eq!(decide(AiMode::Auto, Risk::Critical), Decision::Confirm);
        assert!(asks_to_approve_all("nginx'i kur,  HEPSİNİ onayla"));
        assert!(asks_to_approve_all("onay sormadan yap"));
        assert!(asks_to_approve_all("ONAYSIZ UYGULA"));
        assert!(!asks_to_approve_all("hepsini listele"));
        for m in [AiMode::Ask, AiMode::Smart, AiMode::Manual, AiMode::Auto] {
            assert_eq!(decide(m, Risk::Blocked), Decision::Block);
        }
    }
}
