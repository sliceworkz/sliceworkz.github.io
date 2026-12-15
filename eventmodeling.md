---
layout: library
library: eventmodeling
title: Eventmodeling
description: An opinionated Java framework for event-modeled applications with a vertical slice architecture.
permalink: /eventmodeling/
---
```java
@FeatureSlice(chapter = "Accounts")
public class OpenAccountFeatureSlice
    implements Slice<Banking> {

  public void configureCommand(
      BoundedContextBuilder<Banking> builder) {
    builder.command(OpenAccountCommand.class);
  }
}
```
