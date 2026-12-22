package com.acme.core

import com.acme.core.model.Part

class Engine(val name: String = "engine") {
    fun parts(): List<Part> = listOf(Part("p1"))
}
