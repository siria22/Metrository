use super::Order;
use crate::util::helpers::slug;

pub struct Line {
    pub name: String,
}

pub fn label(o: &Order) -> String {
    slug(&format!("{}", o.lines.len()))
}
