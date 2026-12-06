environment = "prod"

# Only the CloudFront site may call the prod API from a browser.
extra_cors_origins = []

# The family's quizzes live here: keep the table, and keep 35 days of point-in-time backups.
table_deletion_protection = true
point_in_time_recovery    = true

alarms_enabled = true
