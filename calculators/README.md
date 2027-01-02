# `calculators/`

Back-of-envelope capacity calculators (`capacity.js` and view helpers) covering:

- Average & peak QPS
- Daily / multi-year storage growth
- Ingress / egress bandwidth & CDN offload
- Cache RAM sizing (80/20 rule)

Calculator outputs connect directly to Canvas `client` traffic nodes. See [docs/how-to-contribute-a-module.md](../docs/how-to-contribute-a-module.md).

## Calculation assumptions and units

- QPS uses 86,400 seconds per day. The peak multiplier is the ratio of peak traffic to average daily traffic.
- The read ratio must be supplied explicitly, between 0 and 1. For a 100:1 read-to-write workload, use `readRatio: 100 / 101`. There is no implicit default.
- Storage includes replication and assumes 365 days per year. Raw values are in bytes, and formatted values use decimal units.
- Bandwidth values are in megabits per second (Mbps). CDN offload reduces origin egress.
- Cache size is returned in bytes and decimal gigabytes (1 GB = 1,000,000,000 bytes).
