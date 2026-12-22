@file:JvmName("MainKt")

package com.acme.app

import com.acme.core.Engine
import com.acme.core.model.*
import com.acme.util.formatName as fmt
import com.acme.util.Strings.EMPTY
import com.acme.util.Checks
import com.acme.util.braces
import com.acme.util.content
import kotlinx.coroutines.launch
import java.util.UUID
// import com.acme.core.Ghost
/* import com.acme.core.Phantom
   /* nested */ import com.acme.core.Spectre */

fun main() {
    val text = "import com.acme.core.Fake"
    val raw = """
        import com.acme.core.AlsoFake
        ${Engine().name.let { "${it}x" }}
    """
    val ch = '"'
    println(fmt(text + raw + ch + EMPTY + UUID.randomUUID()))
    launch { Checks.ok() }
}
