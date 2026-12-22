pub fn slug(s: &str) -> String {
    s.to_lowercase()
}

const S: &str = "use crate::model::Fake;";
const R: &str = r#"use crate::model::Raw; "quoted" "#;
const B: &[u8] = b"use crate::model::Bytes;";

fn first<'a>(x: &'a str) -> char {
    let _ = (S, R, B, '"', '\'');
    x.chars().next().unwrap_or('x')
}
// use crate::model::Ghost;
/* /* nested */ use crate::model::Phantom; */
