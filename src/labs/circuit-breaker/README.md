# Circuit Breaker & Retry Storm

Retrying a failed call helps when the failure was a one-off. When the service behind it is down, every client retries at the same time, and the service gets several times its normal traffic just when it can handle the least. That is a retry storm.

This lab sends the same traffic through two lanes. One only retries. The other also has a circuit breaker, which stops calling a service that keeps failing.

## The numbers

With `R` requests per step and up to `n` retries, a service that answers nothing receives

`load = R × (1 + n)`

calls per step. Here `R` is 10, so 3 retries turn 10 calls into 40. The service can handle 30.

Calls that got no answer pile up in the service, up to a limit of 100. After the repair it works through these old calls first, although their clients have already given up. If new failures arrive faster than the backlog shrinks, the service stays overloaded even though nothing is broken any more.

## The breaker

- **Closed:** calls go through. Enough failures in a row open the breaker.
- **Open:** requests fail at once, without a call to the service, until the cooldown is over.
- **Half-open:** one call goes through as a probe. If it succeeds the breaker closes, and if it fails the breaker opens again.

**Recovery time** counts the steps from the repair until a step in which every request succeeds.

## Things to try

1. Run 3 steps, break the service, run 5 steps, repair it, and keep stepping. With the default 3 retries, the retries-only lane does not recover.
2. Press **Reset** and repeat with 1 retry. Now it recovers, but later than the lane with the breaker.
3. Raise the cooldown. The service gets fewer calls while it is down, but the breaker notices the repair later.

## What the model leaves out

Retries happen at once, without backoff or jitter, and all clients share one breaker. Real systems usually combine a breaker with backoff, jitter and a limit on retries.

## Credits

- Martin Fowler, [CircuitBreaker](https://martinfowler.com/bliki/CircuitBreaker.html), which credits Michael Nygard's book _Release It!_ for making the pattern popular
- Marc Brooker, [Timeouts, retries, and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/)
- Nathan Bronson and others, [Metastable Failures in Distributed Systems](https://sigops.org/s/conferences/hotos/2021/papers/hotos21-s11-bronson.pdf), on overload that outlasts its cause

The model, its numbers and the text were written for NodeFlow.
