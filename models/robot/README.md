# Otto

The first official 3D pet: a wind-up tin robot. He was modelled
after one drawing; the finished look is the reference now.

Run `models/robot/try.sh` from the repository root to see him on your desktop in
a separate test copy of OpenPets. `try.sh rebuild` makes the model again first
and needs Blender.

| File | What it holds |
| --- | --- |
| `robot.py` | Every part and joint, his ball and his accessories |
| `rig.py` | Turns a pose into joint transforms |
| `clips.py` | Every animation |
| `build.py` | Paint and wear, baking, and the GLB. Run it in Blender; `--clips` only replaces the animations |
| `pictures.mjs` | Packs the baked pictures |
| `photo.py`, `photo.mjs` | Photographs and films him on a paper set for the app's What's new dialog, then packs those frames |
| `package/` | Takes the still pictures and writes the installable pet; `--previews` films what the catalog shows. `otto.mjs` holds the choices |
