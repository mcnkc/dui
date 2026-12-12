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
        for m in [AiMode::Ask, AiMode::Smart, AiMode::Manual, AiMode::Auto] {
            assert_eq!(decide(m, Risk::Blocked), Decision::Block);
        }
    }
}
