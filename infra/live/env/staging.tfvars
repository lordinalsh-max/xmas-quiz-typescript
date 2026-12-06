environment = "staging"

# Lets the local Vite dev server talk to the staging API.
extra_cors_origins = ["http://localhost:5173"]

table_deletion_protection = false
point_in_time_recovery    = false

# Alarms are billed per metric; staging is watched by the e2e and smoke tests instead.
alarms_enabled = false
