# Windows (MSVC): opciones de compilación "Release" OPTIMIZADAS para todo lo que se compila con CMake
# (whisper.cpp y CTranslate2 con su motor ruy).
#
# Por qué: el crate `cmake` de Rust, con el generador de Visual Studio, define CMAKE_<LENGUAJE>_FLAGS_RELEASE
# quitando toda opción /O… (deja que "CMake decida", pero así queda SIN optimizar). Con whisper.cpp el texto era
# ~10 veces más lento; con el traductor (CTranslate2) cada frase tardaba ~3 veces más que en Linux.
# CMake 3.21+ lee este archivo desde la variable de entorno CMAKE_TOOLCHAIN_FILE (definida en el workflow) y FORCE
# se impone a lo que define el crate. /MT = biblioteca de C estática, la misma que usa toda la app.
set(CMAKE_C_FLAGS_RELEASE "/MT /O2 /Ob2 /DNDEBUG" CACHE STRING "" FORCE)
set(CMAKE_CXX_FLAGS_RELEASE "/MT /O2 /Ob2 /DNDEBUG /utf-8 /EHsc" CACHE STRING "" FORCE)
