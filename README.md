# Metrository

Every repository has its own world.

[한국어](README.ko.md)

<!-- Poster of this repository goes here after the first Pages deploy. -->

**Try it:** https://siria22.github.io/Metrository/

## What it does

Metrository reads a public GitHub repository in your browser and draws its file dependencies as a subway map. Each station is a file, each line joins a group of related files, and a file linked to two or more lines becomes a transfer station.

Next to the map, an Identity card sums up the repository in four parts: its type, its city layout, its scale, and how complex it is compared with 15 real metro networks.

## How to use

1. Enter `owner/repo` or a GitHub repository address and press **Build map**.
2. Tune the map in **Map settings**: a preset (Simple, Standard, Detailed), the number of lines and stations, and the Paper or Night theme.
3. Press **Download** to save the map as SVG or PNG, or as a 2400×3600 poster with the Identity card and a QR code. You can also copy a share link or share to X and Facebook.
4. Press **View growth** and pick 2 to 12 commits to see how the map changed over time.

Supported languages: TypeScript, JavaScript, Kotlin, Java, Python, Rust.

Without a token, GitHub allows 60 API calls an hour, which is enough for small repositories. A private repository needs a fine-grained token with Contents read access. The token stays in the open tab's memory, is sent only to `api.github.com`, and never goes into a share link.

## License

The code is under the [MIT License](LICENSE).

The comparison data for the 15 metro networks comes from Gallotti, Porter & Barthelemy (2016), *Science Advances* 2:e1500445, Table S1 ([doi:10.1126/sciadv.1500445](https://doi.org/10.1126/sciadv.1500445)). It is licensed under CC BY-NC 4.0, not MIT. The paper dates the data to 2009, so today's networks may differ.
