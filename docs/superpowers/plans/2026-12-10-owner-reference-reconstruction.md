# Reference character reconstruction implementation plan

Goal: reproduce the owner-selected two endpoints, not replace the target.
Architecture: immutable source reference, restored complete authoring mesh,
independent shape channels, matched three-view validation. Runtime unchanged.
Tech: Blender 5.2, Python, TypeScript, Three.js/Vite, local QA receipts.
Spec: docs/visual-canon/OWNER_REFERENCE_20261210.md

Task 1: pin reference and separate accepted target from implementation status.
Test hash/size, exact endpoint totals 0 and 180, no visual PASS default.
Task 2: restore complete donor mesh, preserve vertex/face order, transfer
existing 15 regional channels, author fitted short trunks and reference pose.
Test finite coordinates, endpoint repeatability, 15 independent level controls,
whole feet present, saved blend reload, glTF reimport and limits recorded.
Task 3: embed the owner reference in Blender and display all six renders beside
it in a local browser. Test source image and GLB pins, endpoint labels, real
morph activity, no game storage and no production entry changes.
Task 4: compare actual results visually; record unresolved mismatch honestly.
Do not call the reconstruction done if likeness is not established.
Rollback: remove only new QA files or revert this branch; never alter saves.