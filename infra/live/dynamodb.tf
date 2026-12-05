# Single table (ADR 0001). Must match apps/backend/src/data/tableDefinition.ts, which the
# integration tests use; a unit test checks the two stay in step.
resource "aws_dynamodb_table" "main" {
  name                        = local.name
  billing_mode                = "PAY_PER_REQUEST" # on-demand: pay per request, nothing idle
  hash_key                    = "PK"
  range_key                   = "SK"
  deletion_protection_enabled = var.table_deletion_protection

  attribute {
    name = "PK"
    type = "S"
  }
  attribute {
    name = "SK"
    type = "S"
  }
  attribute {
    name = "quizListPk"
    type = "S"
  }
  attribute {
    name = "quizListSk"
    type = "S"
  }

  global_secondary_index {
    name = "QuizList"
    key_schema {
      attribute_name = "quizListPk"
      key_type       = "HASH"
    }
    key_schema {
      attribute_name = "quizListSk"
      key_type       = "RANGE"
    }
    projection_type    = "INCLUDE"
    non_key_attributes = ["quizId", "title", "questionCount", "createdAt", "updatedAt"]
  }

  ttl {
    attribute_name = "expiresAt"
    enabled        = true
  }

  point_in_time_recovery {
    enabled = var.point_in_time_recovery
  }

  server_side_encryption {
    enabled = true # AWS owned key unless a CMK is given: no extra cost
  }
}
