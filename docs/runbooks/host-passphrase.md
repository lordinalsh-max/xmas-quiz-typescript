# Runbook: set the host passphrase

Creating quizzes and games requires the host passphrase (`x-host-key` header). The backend
stores only its **SHA-256 hash**, in an SSM Parameter Store `SecureString`:

| Environment | Parameter                          |
| ----------- | ---------------------------------- |
| staging     | `/xmas-quiz/staging/host-key-hash` |
| prod        | `/xmas-quiz/prod/host-key-hash`    |

Terraform deliberately does not manage this parameter, so neither the passphrase nor its
hash ever appears in Terraform state, plans or CI logs. The Lambda functions that need it
(`quiz-api`, `create-game`) may read exactly this one parameter.

## Choose a passphrase

Use at least four random words (e.g. from a password manager's passphrase generator). The
hash is a plain SHA-256, which is only safe for high-entropy values: a short or guessable
passphrase could be brute-forced by anyone who obtained the hash.

## Set or rotate it (PowerShell)

The passphrase is read without echoing and never appears on a command line or in history:

```powershell
$secure = Read-Host -AsSecureString 'Host passphrase'
$plain  = [Runtime.InteropServices.Marshal]::PtrToStringBSTR(
            [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure))
$bytes  = [Text.Encoding]::UTF8.GetBytes($plain)
$hash   = -join ([Security.Cryptography.SHA256]::Create().ComputeHash($bytes) |
            ForEach-Object { $_.ToString('x2') })
aws ssm put-parameter --profile xmas-quiz-typescript --region eu-west-2 `
  --name /xmas-quiz/staging/host-key-hash --type SecureString --value $hash --overwrite
Remove-Variable secure, plain, bytes, hash
```

For prod, change `staging` to `prod` in the parameter name. Use a **different** passphrase
for each: the staging one is also stored in CircleCI (`E2E_HOST_PASSPHRASE`) so the e2e test
can host a game, while the prod one only ever lives in your password manager. After changing
the staging passphrase, update that CircleCI variable too.

Warm Lambdas cache the hash for up to five minutes, so a rotation takes effect within that
time.

## Check it is set (without revealing it)

```powershell
aws ssm describe-parameters --profile xmas-quiz-typescript --region eu-west-2 `
  --parameter-filters Key=Name,Values=/xmas-quiz/staging/host-key-hash `
  --query 'Parameters[].{Name:Name,Type:Type,Version:Version,Modified:LastModifiedDate}'
```

## Why SSM, not Secrets Manager

Secrets Manager adds automatic rotation, a dedicated KMS key and cross-account sharing, for
about $1.40 a month per secret. This value is a hash that a human rotates by hand a few times
a year, so a free `SecureString` encrypted with the AWS-managed `aws/ssm` key, read with a
narrowly scoped IAM policy, is the proportionate choice.
