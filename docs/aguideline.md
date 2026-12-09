## Agent guidelines
### Use the local machines to cut cloud tokens, not to replace the cloud agents:

- Pre-process locally: classify, route, extract structured fields, deduplicate, and summarize or compress long context before it goes up. This is usually the biggest cost lever, since the cloud model then sees a few hundred tokens instead of thousands.
- Run the reasoning agents on a cheap cloud tier: pair this with prompt caching for the stable parts of your prompts.
- Escalate selectively: go to a stronger cloud model only when a cheap agent's output fails validation.
- Handle sensitive data locally: if some inputs can't leave your network, keep those agents on the local replicas.
