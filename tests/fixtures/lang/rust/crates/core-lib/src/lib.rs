//! use crate::ghost::Doc; (a doc comment, not an import)
pub mod model;
mod util;

pub use model::Order;
pub use crate::util::helpers::{slug, self as h};

#[path = "extra/special.rs"]
pub mod special;

pub mod inline_mod {
    pub mod deep;
    use super::util::*;
}

// Edition 2021: `inline_mod` is a module in scope, not an external crate.
use inline_mod::deep::Thing as DeepThing;

#[cfg(test)]
mod tests {
    use super::*;
}
