use super::*;
use core_lib::{
    special,
    inline_mod::deep::Thing,
};
use ::core_lib::util;

pub fn run() {
    let _ = (special::make, Thing);
}
