mod cli;

use core_lib::model::line;
use core_lib::Order;
use anyhow::Result;

fn main() -> Result<()> {
    let _ = (line::label, std::mem::size_of::<Order>());
    cli::run();
    Ok(())
}
