#!/usr/bin/env node
import { runStdio } from "./bootstrap/run-stdio";

// stdio entry point (the package `bin`). Launched by an MCP client as a child
// process; stdout carries protocol messages only, logs go to stderr.
runStdio(process.env);
