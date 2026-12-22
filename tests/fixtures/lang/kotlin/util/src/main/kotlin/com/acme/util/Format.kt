package com.acme.util

fun String.formatName(): String = trim()

val <T> List<T>.second: T get() = this[1]

class Box(val content: String) {
    fun inner() = content
}
