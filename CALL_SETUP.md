# Test real voice and video calls
Roomistry uses WebRTC and a private, mutual-match signaling API. The peer connection exchanges SDP offers and answers through the server, then sends encrypted media directly or via a configured TURN relay. The user grants camera/microphone permission; neither phone numbers nor media recordings are needed.

## Local QA
Requires Node.js 22+ because the test fixture uses node:sqlite.
```sh
npm test
npm run dev
```
Open http://localhost:3000/__qa/rtc and select Run two-peer media test. Two synthetic profiles and a mutual match are created in an in-memory database; both peers use generated canvas video and silent audio, not your real camera or microphone. The fixture checks invitation delivery, duplicate prevention, answer delivery, media packet reception and correct hang-up. It reports only ICE candidate counts, not private network addresses. This route is a development-only fixture and not part of the deployed Worker.

Observed results in the managed test browser: synthetic profiles, mutual match and ICE configuration, offer delivery, duplicate rejection, and answer delivery passed. Actual media connections did not establish (both peers remained in the new state); no media delivery pass is claimed. The result may depend on network or browser configuration. Run the same test locally and test two independent devices after deployment.

## Configure an optional relay
Some networks do not allow a direct WebRTC media connection. For those, use the included Cloudflare Realtime TURN adapter.

1. Sign in at https://dash.cloudflare.com/ and locate Realtime/TURN service. Review pricing, account eligibility and limits before enabling it.
2. Create a TURN key for Roomistry. Save its key ID and API token to the host's server-only secret manager, never the browser or GitHub.
3. Set `TURN_KEY_ID`, `TURN_KEY_API_TOKEN`, and finally `ROOMISTRY_TURN_ENABLE=true`. Set it to false to use the default STUN-only configuration. For the D1 backend apply migration 0003; Firestore uses a private roomistry_turn_grants collection.
4. The Worker requests one-hour ephemeral ICE credentials only for authenticated mutual matches with a maximum eight grants per user per hour. Long-lived credentials stay server-side. Add project-wide quotas/monitoring and billing alerts before broad public use.

Official documentation: https://developers.cloudflare.com/realtime/turn/

## Production acceptance
1. Set up two independent adult test accounts and verify their emails. Complete the profile and mutually like each other.
2. On two devices using supported secure browsers, open the match chat. Start a voice call and accept on the other device. Confirm both people hear each other.
3. Repeat video with one device on a different network. Confirm both video streams, mute/unmute, camera off/on, and end on either side. Check device permissions and use headphones to avoid feedback.
4. Try decline, no answer timeout, connection failure, block during a call, sign-out and a stale invitation. Verify camera/mic tracks stop and unmatched users cannot request credentials or call.
5. Verify calls on the project's published HTTPS URL and mobile browsers. Do not mark live calling verified until a successful two-device media test.

No live TURN key or relay has been provisioned or tested in this source checkpoint.
