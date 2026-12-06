# lx-music-sources

Personal GitHub Release distribution repository for LX Music custom audio-source scripts (Windows Desktop & Android one-click updater).

## Included Scripts

| Display Name | Release Asset Filename | Header `@version` | Header `@author` | Header `@homepage` | Size (bytes) | SHA-256 | Origin / License Note |
| --- | --- | --- | --- | --- | ---: | --- | --- |
| 酷我歌曲宝混合源 | `kw-gequbao-hybrid-v1.0.0.js` | `1.0.0` | `custom` | `https://www.gequbao.com` | 31748 | `9c9ed87a2fbf3b3e0cdf72ddf9cd3c6f72a67926489a7080f9f0c6550a9369c0` | Locally authored custom script |
| 五源合一 | `hebijunge-five-in-one-v1.6.4.js` | `1.6.4` | `研发1号` | `https://github.com/hebijunge/musicfree-plugins` | 345848 | `d00dfdfbb8e07085f587b1a3e37f3936d7104ee4a0491bac7343ffd925634acc` | Re-hosted verbatim from `hebijunge/musicfree-plugins` (`master/plugins/lx.plugin.js`) as a formal GitHub Release asset; upstream repository does not include a `LICENSE` file (for personal learning/use only) |

## Future Release Rules (Important for Auto-Update)

1. Always publish a **non-draft, non-prerelease** GitHub Release marked as **Latest**.
2. Keep **both** `.js` attachments in every new **Latest** Release (even when only one script is updated), matching these filename prefixes:
   - `kw-gequbao-hybrid-v*.js` (matched by `/^kw-gequbao-hybrid.*\.js$/i`)
   - `hebijunge-five-in-one-v*.js` (matched by `/^hebijunge-five-in-one.*\.js$/i`)
3. Preserve each script's `@name`, `@version`, `@author`, and `@homepage` header comments verbatim; clients verify header metadata, anti-downgrade `@version`, and GitHub Release asset SHA-256 digests before applying updates.
4. Also attach `SHA256SUMS.txt` alongside the `.js` files if desired for manual verification.
