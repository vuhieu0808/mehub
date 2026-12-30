import "dotenv/config";
import http from "node:http";

const clientId = process.env.GOOGLE_CLIENT_ID;
const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
const redirectUri = "http://localhost:53682/callback";
const scope = "https://www.googleapis.com/auth/drive.file";

if (!clientId || !clientSecret) {
  throw new Error("Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env first.");
}

const authUrl =
  `https://accounts.google.com/o/oauth2/v2/auth?` +
  new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope,
    access_type: "offline",
    prompt: "consent",
  }).toString();

console.log("Open this URL in your browser:\n", authUrl);

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", redirectUri);
  const code = url.searchParams.get("code");
  if (!code) {
    res.writeHead(400);
    res.end("Missing code parameter");
    return;
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const data = (await tokenRes.json()) as { refresh_token?: string };
  console.log("\nGOOGLE_DRIVE_REFRESH_TOKEN:\n", data.refresh_token);
  res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
  res.end("Done! Copy GOOGLE_DRIVE_REFRESH_TOKEN from your terminal.");
  server.close();
});

server.listen(53682);
