environment = "prod"

# Only the CloudFront site may call the prod API from a browser.
extra_cors_origins = []

# The family's quizzes live here: keep the table, and keep 35 days of point-in-time backups.
table_deletion_protection = true
point_in_time_recovery    = true

# Off since December 2026: the alarms were a proof of concept and their metrics count
# against the CloudWatch free tier. The SNS topic stays, so turning them back on is this line.
alarms_enabled = false
