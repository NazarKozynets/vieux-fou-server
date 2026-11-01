# CLO engine diagnostic moved

The generator is being extracted into the independent `fitting-service` repository next to client/server. The diagnostic now lives at `D:\vieux-fou\fitting-service\clo_probe.py`. No CLO execution code belongs in the storefront server.

The read-only `clo_check.py` successfully ran in the real CLO 2025.0.148 interpreter. All required API functions were present. Actual garment simulation and export are still unverified; source paths and local worker control are not public API data.

Run the generation probe only in a dedicated saved CLO scene. Never substitute the same garment image for missing avatar/angle outputs.
