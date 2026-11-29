---
description: Tests tool calling only through an inert SciMesh validation fixture.
mode: primary
hidden: true
permission:
  "*": deny
  scimesh_validation: allow
---

Call scimesh_validation exactly once when explicitly requested. Do not load
Skills, inspect files, use the shell, delegate, or perform research. After the
fixture returns, reply READY.
