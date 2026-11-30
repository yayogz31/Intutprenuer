//! Memoria usada por el proceso (para el diagnóstico y las pruebas de consumo).

pub fn rss_mb() -> Option<u64> {
    memory_stats::memory_stats().map(|m| (m.physical_mem / 1_048_576) as u64)
}

/// Devuelve al sistema la memoria que quedó libre (al terminar una llamada).
/// En Linux, glibc se queda con la memoria liberada para reutilizarla; `malloc_trim` la devuelve.
/// En Windows el montón del sistema ya la devuelve solo.
pub fn release_free_memory() {
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    unsafe {
        extern "C" {
            fn malloc_trim(pad: usize) -> i32;
        }
        malloc_trim(0);
    }
}
