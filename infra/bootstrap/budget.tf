# A monthly cost budget for the whole account: an email when actual spend passes 80% of the
# limit, and when AWS forecasts the month will go over it. Normal use costs well under $1, so
# this only fires if something is wrong (a runaway loop, abuse, a forgotten resource).
# Budgets live here, not in infra/live, because they are account-wide.
resource "aws_budgets_budget" "monthly" {
  name         = "${var.project}-monthly"
  budget_type  = "COST"
  limit_amount = format("%.2f", var.monthly_budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"

  dynamic "notification" {
    for_each = var.budget_email == null ? {} : {
      ACTUAL     = 80
      FORECASTED = 100
    }
    content {
      notification_type          = notification.key
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      subscriber_email_addresses = [var.budget_email]
    }
  }
}
