\# Load Balancer Algorithms

\## Overview

A load balancer distributes incoming requests across multiple servers to improve availability, performance, and resource utilization.

This Concept Lab demonstrates three common load-balancing algorithms through an interactive simulation.

\## Algorithms

\### 1. Round Robin

Distributes incoming requests across servers in a repeating order.

For three servers, the sequence is:

Server 1 → Server 2 → Server 3 → Server 1

\### 2. Least Connections

Directs each new request to the server with the fewest active connections.

When multiple servers have the same number of active connections, the simulation rotates between the eligible servers.

\### 3. Weighted Round Robin

Distributes requests according to the weight assigned to each server.

The default server weights are:

\- Server 1: 3

\- Server 2: 2

\- Server 3: 1

This produces a repeating distribution of 3:2:1.

\## Simulation Features

\- Select between the three algorithms.

\- Send requests to servers.

\- View active connections and handled requests.

\- Monitor traffic distribution.

\- Complete pending requests.

\- Reset the simulation.

\## Traffic Calculation

The traffic percentage for each server is calculated as:

`(Requests handled by server / Total requests) × 100`

\## Running Tests

Run the project tests using:

```bash

npm test

```
