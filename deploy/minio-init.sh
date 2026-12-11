#!/bin/sh
# One-shot job of docker-compose.prod.yml: creates the bucket and lets anyone read an object whose
# key they know. Unlike `mc anonymous set download`, listing the bucket stays forbidden: the keys are
# random and the bucket also holds print files.
set -eu
mc alias set store http://minio:9000 "$MINIO_ROOT_USER" "$MINIO_ROOT_PASSWORD" >/dev/null
mc mb --ignore-existing "store/$S3_BUCKET"
cat > /tmp/policy.json <<JSON
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Principal": { "AWS": ["*"] },
      "Action": ["s3:GetObject"],
      "Resource": ["arn:aws:s3:::$S3_BUCKET/*"]
    }
  ]
}
JSON
mc anonymous set-json /tmp/policy.json "store/$S3_BUCKET"
echo "bucket $S3_BUCKET ready"
