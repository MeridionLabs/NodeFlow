# Simulation Math: Understanding Live Metrics

NodeFlow's simulation metrics help explain how a system behaves under different traffic conditions. This guide introduces latency percentiles, throughput, queueing, and the relationship between requests and response time.

## 1. Understanding Latency

Latency is the time taken to process a request and return a response. It is usually measured in milliseconds (ms).

For example, if a request takes 120 ms from the time it arrives until its response is returned, its latency is 120 ms.

A system handles many requests, and each request may take a different amount of time. Looking at only one request or one average does not show the complete picture.

### What are p50, p95, and p99?

Percentiles describe how request latencies are distributed.

- **p50 (median):** 50% of requests complete at or below this latency.
- **p95:** 95% of requests complete at or below this latency.
- **p99:** 99% of requests complete at or below this latency.

Consider a system that handles 1,000 requests:

| Request group | Number of requests |  Latency |
| ------------- | -----------------: | -------: |
| Group 1       |                900 |    50 ms |
| Group 2       |                 80 |   100 ms |
| Group 3       |                 19 |   300 ms |
| Group 4       |                  1 | 1,000 ms |

Using the nearest-rank percentile method:

- p50 is 50 ms.
- p95 is 100 ms.
- p99 is 300 ms.

This tells us that most requests are quick, but a smaller group takes considerably longer. The slowest request takes 1,000 ms.

### Why averages can hide tail latency

The average latency for the example above is 59.7 ms. That number looks fairly low, but it does not reveal that some requests take 300 ms or even 1,000 ms.

This is called **tail latency**: the slower end of the request-latency distribution.

Averages combine all observations into one number. A small number of unusually slow requests can therefore be hidden by a large number of fast requests.

Percentiles provide additional information:

- p50 gives an idea of typical request performance.
- p95 helps reveal slower experiences affecting a larger minority of requests.
- p99 highlights latency near the slowest end of the distribution.

When evaluating a system, it is useful to consider these values together rather than relying only on the average.

## 2. Throughput and Requests Per Second

Throughput describes how much work a system completes over a period of time.

For request-based systems, it is often measured as requests per second (RPS).

For example, if a service completes 600 requests in 10 seconds:

$$
RPS = \frac{600}{10} = 60
$$

The service has an average throughput of 60 requests per second during that interval.

Throughput and latency are related, but they measure different things:

- Throughput tells us how many requests are completed over time.
- Latency tells us how long individual requests take.

A system can have high throughput while some requests still experience high latency.

## 3. Little's Law

Little's Law describes the relationship between the average number of items in a system, their arrival rate, and the average time they spend in the system.

$$
L = \lambda \times W
$$

Where:

- **L** = average number of requests in the system.
- **λ (lambda)** = average arrival rate, measured in requests per second.
- **W** = average time spent in the system, measured in seconds.

### Numerical example

Imagine a service receives 20 requests per second. Each request spends an average of 2 seconds in the system.

Applying Little's Law:

$$
L = 20 \times 2 = 40
$$

On average, 40 requests are in the system at a given time. This includes requests waiting in a queue and requests currently being processed.

Now suppose the average time in the system increases to 4 seconds while the arrival rate remains 20 requests per second:

$$
L = 20 \times 4 = 80
$$

The average number of requests in the system increases to 80.

This illustrates why rising response times can also lead to more requests accumulating in a system.

Little's Law describes long-run averages under stable conditions. It should not be treated as a guarantee about every individual request or every moment during a changing workload.

## 4. Queueing and Queue Saturation

A queue holds requests that have arrived but cannot be processed immediately.

Consider a service that can process 100 requests per second.

- If 60 requests arrive each second, the service has spare processing capacity.
- If 100 requests arrive each second, incoming traffic is using the full processing capacity.
- If 130 requests arrive each second, requests arrive faster than the service can process them.

In the last case, the queue can grow because more work arrives than can be completed.

This condition is called **queue saturation**.

### Utilization

For a simple single-server model, utilization can be represented as:

$$
\rho = \frac{\lambda}{\mu}
$$

Where:

- **λ** = arrival rate.
- **μ (mu)** = service capacity, or the average number of requests the server can process per second.

If a server processes 100 requests per second and receives 75 requests per second:

$$
\rho = \frac{75}{100} = 0.75
$$

Its utilization is 75%.

As utilization approaches 100%, there is less spare capacity to handle bursts of incoming traffic. Waiting times can become more sensitive to changes in traffic and processing time.

When the arrival rate remains above the service capacity, the backlog can continue growing unless traffic decreases or processing capacity increases.

## 5. How to Interpret the Metrics Together

Metrics are more useful when considered together.

| Metric          | What it helps explain                        |
| --------------- | -------------------------------------------- |
| p50 latency     | Typical request latency                      |
| p95 latency     | Slower request experiences                   |
| p99 latency     | Latency near the slowest end                 |
| RPS             | Request throughput                           |
| Error rate      | How frequently requests fail                 |
| Queue depth     | How many requests are waiting                |
| Cache hit ratio | How often requests are served from the cache |

For example, imagine that incoming traffic increases:

1. RPS rises as more requests are processed.
2. The service approaches its processing capacity.
3. Queue depth begins increasing.
4. Requests spend longer waiting, which can increase latency.
5. If the system cannot keep up, errors may also increase.

This is one possible pattern, not a rule that every system will follow. Actual behaviour depends on the architecture, workload, and available resources.

## 6. A Practical Metrics Checklist

When examining a simulation, consider these questions:

- Is p50 low while p95 or p99 is much higher?
- Is throughput keeping up with the incoming workload?
- Is queue depth stable or continuously increasing?
- Is utilization approaching the available processing capacity?
- Are errors increasing as traffic changes?
- Does the cache hit ratio change when the workload changes?

Looking at these metrics together gives a more useful picture of system behaviour than relying on a single number.

## 7. Key Takeaways

- Latency measures how long a request takes.
- Percentiles show how latency is distributed across requests.
- Averages alone can hide slow requests and tail-latency problems.
- Throughput measures completed work over time.
- Little's Law connects the average number of requests in a system with arrival rate and time spent in the system.
- Queue saturation occurs when incoming work exceeds available processing capacity.
- Multiple metrics should be examined together to understand system performance.
