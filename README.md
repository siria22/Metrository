# Metrository

> Every repository has its own world.

[한국어](README.ko.md)

![Metro map of the Metrository repository, drawn by Metrository](assets/metrository_img.png)

**Try it:** [https://siria22.github.io/Metrository/](https://siria22.github.io/Metrository/)

## :: About Project ::

Metrository reads a public GitHub repository in your browser and draws the dependencies between its files as a metro map. Each station is a file, and each line joins a group of connected files. A file linked to two or more lines becomes a transfer station.

Next to the map, the Identity card sums up the repository in four parts. It is not a strict or authoritative classification, so take it just for fun.

- Type: the shape the lines make together.
- City: how many groups of lines there are and how they connect.
- Scale: how big the repository is.
- Complexity: how complex the network is compared with real metro networks. The comparison maps are simplified drawings of each network's features, so they differ from the real lines.

## :: How to Use ::

- Enter `owner/repo` or a GitHub repository address and press **Build map**.
- Tune the map in **Map settings**: a preset (Simple, Standard, Detailed), the number of lines and stations, and the Paper or Night theme.
- Press **Download** to save the map as SVG or PNG.
  - You can also save it as a 2400×3600 poster with the Identity card and a QR code.
  - You can copy a share link, or share to X and Facebook.
- Press **View growth** and pick 2 to 12 commits to see how the map changed over time.

Supported languages: TypeScript, JavaScript, Kotlin, Java, Python, Rust (as of December 24, 2026)

## :: GitHub API ::

Without a token, the GitHub API rate limit can run out quickly.

- API calls per IP address = 60 [calls/hr]

Without a token, building one map makes 2 API calls, and **View growth** makes 1 more call for each commit you pick.

The limit runs out especially fast when several people call the API from the same IP address.

Put a fine-grained token in `GitHub token (PAT)` and the limit rises to 5,000 calls an hour for that account. (The token is used for public repositories too.)

## :: Fine-grained token ::

To open a private repository, Metrository needs to read that repository's contents.

Put a fine-grained token with Contents read access in the `GitHub token (PAT)` field.

1. Click your profile picture at the top right of GitHub and go to Settings.
2. At the bottom of the left menu, open Developer settings > Personal access tokens > Fine-grained tokens.
3. Click Generate new token.
4. Fill in Token name and Description as you like. (Keep the Expiration short.)
5. Under Repository access, choose All repositories, or choose Only select repositories and pick the repositories to open.
6. Under Permissions, click Add permissions and set Contents to Read-only.
7. Click Generate token, copy the token and paste it into the token field.

> A classic token also works, but a fine-grained token is recommended.

The token stays only in the open tab's memory and is sent only to api.github.com. It never goes into a share link and is never collected.

## :: License ::

This project is licensed under the [MIT License](LICENSE).

The comparison data for the 15 metro networks comes from Gallotti, Porter & Barthelemy (2016), *Science Advances* 2:e1500445, Table S1 ([doi:10.1126/sciadv.1500445](https://doi.org/10.1126/sciadv.1500445)). It is licensed under CC BY-NC 4.0, not MIT. The paper dates the data to 2009, so today's networks may differ.
