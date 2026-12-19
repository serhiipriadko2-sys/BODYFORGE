# BODYFORGE V31 local game preview

V31 is an opt-in developer asset, not a production replacement. The main game uses it on loopback when a verified local asset is present. The production build and explicitly selected historical foundation reviews keep their existing avatar paths.

## Local setup

Copy only the approved export named `reference-body-relief31.glb` into `.bodyforge-qa/v31-game/` before starting Vite. Verify 45,065,460 bytes and SHA-256:

    f7ac9bdad69654d5075b869028db14ec6960fae9da5acd4981f8c9272d1e35b8

Keep the GLB, reference imagery, Blender scenes and QA artifacts outside Git. If the file is absent, a standard checkout continues to use its normal avatar. No owner profile needs to be exported or imported. Keep the existing browser profile and exact loopback origin to access its own local save.

Start the dev server on loopback and open Character. The preview has 0/90/180 shortcuts, a complete 0–180 scale, independent sliders for 15 regions and a return to the saved form. Preview values live in memory only. V31 uses one outfit mesh; options it cannot represent are not offered in this view. The stored wardrobe is not migrated or removed.

## Upgrades in the local game

A character with a complete version-1 record for all 15 zones can resume individual upgrades once V31 renders successfully. The viewer checks the record again before applying an upgrade to the current profile. A failed frame closes the controls. Returning to the saved form ends the free preview.

Existing four-group profiles keep their original four controls and prices. Loading V31 never converts them. The explicit regional review still has its own migration flow. Invalid zone records remain blocked.

## Verification

With the V31-enabled dev server running on `http://127.0.0.1:5173`, use:

    node qa/v31-game-e2e.mjs
    node qa/v31-game-e2e.mjs --render-admission
    node qa/v31-game-e2e.mjs --zone-admission

The last two commands simulate a failed first frame and a later rendering failure. They then verify recovery, a single purchase and read-back after reload in disposable four-group and 15-zone profiles respectively.

The script uses a disposable Chrome profile and synthetic saves, validates every total and region level against actual morph weights for the body and shorts, checks legacy and regional synthetic saves, and closes its own browser. It never uses the player`s Chrome profile.

The source-only authoring snapshot is on the `research/bf-reference-v31-20261219` branch. It is not a dependency of the production web build.
