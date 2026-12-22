package com.acme.util

// Braces inside strings, templates and char literals must not change the nesting depth.
const val OPEN = "{ ${"{"} "
val CLOSE = '}'
val RAW = """ { ${ "{" } """

fun braces() = OPEN + CLOSE + RAW
