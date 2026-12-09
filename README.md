# NightWatch AI Web Dashboard

This is the hackathon-friendly web version of NightWatch. It has no Streamlit dependency and can be deployed as a static site.

## What runs where

| Job | Service |
| --- | --- |
| Dashboard | Static web site |
| Saved incident analyses | Supabase Postgres + Anonymous Auth |
| AI briefing and historical-document search | AWS Lambda + Amazon Bedrock + Amazon S3 |

The dashboard automatically works in demo mode if the cloud configuration has not been added. This is intentional: the presentation remains reliable even if a cloud service is unavailable.

## Configure Supabase

1. Create a Supabase project.
2. In **Authentication → Providers**, enable **Anonymous sign-ins**.
3. Run [supabase/schema.sql](supabase/schema.sql) in the Supabase SQL editor.
4. Edit `dist/config.js` with your project URL and **anon/publishable** key. This key is designed to be public; never put a service-role key in browser code.

## Configure AWS

Deploy the Python API behind API Gateway + Lambda. The browser calls only `INCIDENT_API_URL`; all AWS credentials remain on the server. The Lambda should:

1. Receive `POST /analyze` with `{ "log": "..." }`.
2. Read historical incidents/runbooks from S3.
3. Run the evidence search and call Amazon Bedrock for the final briefing.
4. Return the shape used by `dist/app.js`.

Add the API Gateway URL to `INCIDENT_API_URL` in `dist/config.js`, then set API Gateway CORS to the dashboard domain.

## Hackathon demo

Paste a failing checkout log, click **Analyze incident**, show the agent handoffs and citations, then click **Save to Supabase**. If the AWS API is configured, the same button sends the alert to the real AWS analysis endpoint; otherwise it uses the reliable demo scenario.
