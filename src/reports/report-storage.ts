import { S3Client, type S3ClientConfig } from "@aws-sdk/client-s3";

export type ReportStorageConfig = {
  bucket: string;
  region: string;
  endpoint?: string;
  forcePathStyle: boolean;
};

export function reportStorageConfig(): ReportStorageConfig | null {
  const bucket = process.env.REPORT_S3_BUCKET;
  const region = process.env.AWS_REGION;
  if (!bucket || !region) return null;
  return {
    bucket,
    region,
    endpoint: process.env.REPORT_S3_ENDPOINT || undefined,
    forcePathStyle: process.env.REPORT_S3_FORCE_PATH_STYLE === "true",
  };
}

export function reportStorageClient(config: ReportStorageConfig) {
  const options: S3ClientConfig = {
    region: config.region,
    endpoint: config.endpoint,
    forcePathStyle: config.forcePathStyle,
  };
  return new S3Client(options);
}
