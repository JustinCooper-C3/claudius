//! Error types for the template domain.

use thiserror::Error;

use crate::commands::CommandError;

/// Errors originating from the template domain (CRUD, instantiation).
#[derive(Debug, Error)]
pub enum TemplateError {
    /// The requested template does not exist.
    #[error("template not found: {id}")]
    NotFound { id: String },

    /// A template with this name already exists.
    #[error("template name already exists: {name}")]
    NameConflict { name: String },

    /// Attempted to modify a canned (built-in) template.
    #[error("cannot modify canned template: {id}")]
    CannotModifyCanned { id: String },

    /// Invalid input provided to a template operation.
    #[error("invalid input: {message}")]
    InvalidInput { message: String },

    /// Config directory creation failed during instantiation.
    #[error("config dir creation failed: {0}")]
    ConfigDirCreation(String),

    /// Generic I/O error.
    #[error(transparent)]
    Io(#[from] std::io::Error),

    /// JSON serialization/deserialization error.
    #[error("serialization error")]
    Serialization(#[from] serde_json::Error),
}

/// Convenience alias for template domain results.
pub type Result<T> = std::result::Result<T, TemplateError>;

/// Convert `TemplateError` to `CommandError` with appropriate redaction.
impl From<TemplateError> for CommandError {
    fn from(err: TemplateError) -> Self {
        match err {
            TemplateError::NotFound { ref id } => CommandError {
                code: "TEMPLATE_NOT_FOUND".into(),
                message: err.to_string(),
                details: Some(serde_json::json!({ "template_id": id })),
            },
            TemplateError::NameConflict { ref name } => CommandError {
                code: "TEMPLATE_NAME_CONFLICT".into(),
                message: err.to_string(),
                details: Some(serde_json::json!({ "name": name })),
            },
            TemplateError::CannotModifyCanned { ref id } => CommandError {
                code: "TEMPLATE_CANNOT_MODIFY_CANNED".into(),
                message: err.to_string(),
                details: Some(serde_json::json!({ "template_id": id })),
            },
            TemplateError::InvalidInput { .. } => CommandError {
                code: "TEMPLATE_INVALID_INPUT".into(),
                message: err.to_string(),
                details: None,
            },
            TemplateError::ConfigDirCreation(ref msg) => CommandError {
                code: "TEMPLATE_CONFIG_DIR_CREATION".into(),
                message: err.to_string(),
                details: Some(serde_json::json!({ "reason": msg })),
            },
            // Redact internal errors
            TemplateError::Io(_) | TemplateError::Serialization(_) => CommandError {
                code: "INTERNAL_ERROR".into(),
                message: "An internal error occurred".into(),
                details: None,
            },
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn error_display_not_found() {
        let err = TemplateError::NotFound {
            id: "test-123".into(),
        };
        assert!(err.to_string().contains("test-123"));
    }

    #[test]
    fn error_display_name_conflict() {
        let err = TemplateError::NameConflict {
            name: "My Template".into(),
        };
        assert!(err.to_string().contains("My Template"));
    }

    #[test]
    fn error_display_cannot_modify_canned() {
        let err = TemplateError::CannotModifyCanned {
            id: "canned-test".into(),
        };
        assert!(err.to_string().contains("canned-test"));
    }

    #[test]
    fn error_display_invalid_input() {
        let err = TemplateError::InvalidInput {
            message: "name empty".into(),
        };
        assert!(err.to_string().contains("name empty"));
    }

    #[test]
    fn error_display_config_dir_creation() {
        let err = TemplateError::ConfigDirCreation("slug collision".into());
        assert!(err.to_string().contains("slug collision"));
    }

    #[test]
    fn command_error_not_found() {
        let err = TemplateError::NotFound { id: "t-123".into() };
        let cmd = CommandError::from(err);
        assert_eq!(cmd.code, "TEMPLATE_NOT_FOUND");
        assert!(cmd.details.is_some());
    }

    #[test]
    fn command_error_name_conflict() {
        let err = TemplateError::NameConflict {
            name: "Test".into(),
        };
        let cmd = CommandError::from(err);
        assert_eq!(cmd.code, "TEMPLATE_NAME_CONFLICT");
    }

    #[test]
    fn command_error_cannot_modify_canned() {
        let err = TemplateError::CannotModifyCanned {
            id: "canned-x".into(),
        };
        let cmd = CommandError::from(err);
        assert_eq!(cmd.code, "TEMPLATE_CANNOT_MODIFY_CANNED");
    }

    #[test]
    fn command_error_invalid_input() {
        let err = TemplateError::InvalidInput {
            message: "bad".into(),
        };
        let cmd = CommandError::from(err);
        assert_eq!(cmd.code, "TEMPLATE_INVALID_INPUT");
    }

    #[test]
    fn command_error_io_is_redacted() {
        let err = TemplateError::Io(std::io::Error::new(
            std::io::ErrorKind::NotFound,
            "secret path",
        ));
        let cmd = CommandError::from(err);
        assert_eq!(cmd.code, "INTERNAL_ERROR");
        assert!(!cmd.message.contains("secret"));
    }

    #[test]
    fn command_error_serialization_is_redacted() {
        let json_err = serde_json::from_str::<String>("not json").unwrap_err();
        let err = TemplateError::Serialization(json_err);
        let cmd = CommandError::from(err);
        assert_eq!(cmd.code, "INTERNAL_ERROR");
    }

    #[test]
    fn all_error_codes_are_uppercase() {
        let errors: Vec<TemplateError> = vec![
            TemplateError::NotFound { id: "x".into() },
            TemplateError::NameConflict { name: "x".into() },
            TemplateError::CannotModifyCanned { id: "x".into() },
            TemplateError::InvalidInput {
                message: "x".into(),
            },
            TemplateError::ConfigDirCreation("x".into()),
            TemplateError::Io(std::io::Error::new(std::io::ErrorKind::Other, "x")),
        ];

        for err in errors {
            let cmd = CommandError::from(err);
            assert_eq!(cmd.code, cmd.code.to_uppercase());
        }
    }
}
