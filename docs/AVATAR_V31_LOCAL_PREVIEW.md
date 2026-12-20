# BODYFORGE V31 local game preview

V31 is an opt-in developer asset, not a production replacement. The main game uses it on loopback when a verified local asset is present. The production build and explicitly selected historical foundation reviews keep their existing avatar paths.

## Local setup

Copy only the approved export named `reference-body-relief31.glb` into `.bodyforge-qa/v31-game/` before starting Vite. Verify 45,065,460 bytes and SHA-256:

    f7ac9bdad69654d5075b869028db14ec6960fae9da5acd4981f8c9272d1e35b8

Keep the GLB, reference imagery, Blender scenes and QA artifacts outside Git. If the file is absent, a standard checkout continues to use its normal avatar. No owner profile needs to be exported or imported. Keep the existing browser profile and exact loopback origin to access its own local save.

Start the dev server on loopback and open Character. The home progress card and character use the same saved scale from 0 to 180, including the four group totals. The character screen has 15 zones at 12 points each. Each purchase adds one point to the chosen zone for 25 earned coins. The character screen shows the wallet, price, unavailable actions and maxed zones.

The explicit loopback route `/?v31Preview=1#forge` keeps the 0/90/180 shortcuts and individual sliders for authoring checks. The review route disables purchases and never saves its preview values. V31 uses one outfit mesh. The wardrobe data remains available to other avatar modes.

## Upgrades in the local game

A character can spend coins after V31 renders successfully. Before the first purchase on a four-group profile, the user sees the existing proportional conversion to zone levels. The first successful purchase persists the converted levels and one additional point. A complete version-1 record resumes at its original levels. A failed frame or an invalid zone record blocks purchases. The original four-group progression still applies when the local V31 asset is unavailable and the profile has no zone record.

## Verification

With the V31-enabled dev server running on `http://127.0.0.1:5173`, use:

    node qa/v31-game-e2e.mjs
    node qa/v31-game-e2e.mjs --render-admission
    node qa/v31-game-e2e.mjs --zone-admission

The last two commands test the normal character screen with a disposable four-group or 15-zone profile. They check first-frame and later-frame failures, purchase recovery, exact debit, the home meters, and read-back after reload. The first command checks the explicit authoring view.

The script uses a disposable Chrome profile and synthetic saves, validates every total and region level against actual morph weights for the body and shorts, checks legacy and regional synthetic saves, and closes its own browser. It never uses the player`s Chrome profile.

For profiles that already contain a valid 15-zone save, the fallback view shows the saved total and all zone levels without a purchase control. It does not convert the profile back to legacy progression.

To test a freshly built production preview, set `BODYFORGE_QA_ORIGIN` to its loopback origin and `BODYFORGE_QA_EXPECT_ENTRY_SHA256` to the SHA-256 of the entry JavaScript referenced by `dist/index.html`, then run:

    node qa/v31-game-e2e.mjs --production-readonly

This checks the read-only character screen at 320×568 and verifies that the synthetic primary save and backup are unchanged after navigation and reload.

The source-only authoring snapshot is on the `research/bf-reference-v31-20261219` branch. It is not a dependency of the production web build.
