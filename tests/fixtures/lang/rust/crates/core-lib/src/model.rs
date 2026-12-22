pub mod line;

use serde::Serialize;
use std::collections::HashMap;

#[derive(Serialize)]
pub struct Order {
    pub lines: HashMap<String, line::Line>,
}
