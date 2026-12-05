
#pragma once

#include <stddef.h>
#include <errno.h>
#include <stdint.h>
#include <stdlib.h>
#include <stdio.h>
#include <string.h>
#include <optional>
// because it's removing the printf macro
#include <cstdio> // IWYU pragma: keep

#include "params.cpp"


// debugging

#define debug(level, code) if (DEBUG_LEVEL >= (level)) { code ; }

#define INDENT "    "

#define real_printf (printf)
#define real_fprintf (fprintf)
#if DEBUG_LEVEL >= 2
    static int debug_depth = 0;
    #define inc_debug_depth() do { \
        debug_depth++; \
    } while (0)
    #define dec_debug_depth() do { \
        debug_depth--; \
    } while (0)
    #define print_line_padding() do { \
        for (int i = 0; i < debug_depth; i++) { \
            real_printf(INDENT); \
        } \
    } while (0)
    #define fprint_line_padding(stream) do { \
        for (int i = 0; i < debug_depth; i++) { \
            real_fprintf(stream, INDENT); \
        } \
    } while (0)
    #define printf(...) do { \
        print_line_padding(); \
        real_printf(__VA_ARGS__); \
    } while (0)
    #define fprintf(stream, ...) do { \
        print_line_padding(); \
        real_fprintf(stream, __VA_ARGS__); \
    } while (0)
#else
    #define inc_debug_depth()
    #define dec_debug_depth()
    #define print_line_padding()
    #define fprint_line_padding(stream)
#endif

// diagnostics

#define error(format, ...) \
    do { \
        real_fprintf(stderr, "Error: " format "\n    at %s:%i\n" __VA_OPT__(,) __VA_ARGS__, __FILE__, __LINE__); \
        exit(EXIT_FAILURE); \
    } while (0)

#define unexpected_error(format, ...) \
    do { \
        real_fprintf(stderr, "Unexpected error: " format "\n    at %s:%i\n" __VA_OPT__(,) __VA_ARGS__, __FILE__, __LINE__); \
        exit(EXIT_FAILURE); \
    } while (0)

#define plural(value, str) (value), (value == 1 ? "" : str)

// better allocation functions

template<typename T>
concept DoesntHaveFlexibleArrayMember = requires {
    ([] () -> void {
        struct Test {
            T x;
            T y;
        };
    })();
};

template<typename T> requires(DoesntHaveFlexibleArrayMember<T>)
T* safe_malloc() {
    void* out = malloc(sizeof(T));
    if (out == nullptr) {
        error("In malloc(): %s", strerror(errno));
    }
    return (T*)out;
}

template<typename T> requires(DoesntHaveFlexibleArrayMember<T>)
T* safe_malloc(size_t len) {
    void* out = malloc(sizeof(T) * len);
    if (out == nullptr) {
        error("In malloc(): %s", strerror(errno));
    }
    return (T*)out;
}

template<typename T>
T* safe_malloc(size_t len, size_t size) {
    void* out = malloc(len * size);
    if (out == nullptr) {
        error("In malloc(): %s", strerror(errno));
    }
    return (T*)out;
}

template<typename T>
T* safe_realloc(T* ptr, size_t len) {
    void* out = realloc(ptr, len * sizeof(T));
    if (out == nullptr) {
        error("In realloc(): %s", strerror(errno));
    }
    return (T*)out;
}

void safe_free(void* ptr) {
    free(ptr);
}


// options

using std::optional;
constexpr const std::nullopt_t nullopt = std::nullopt;


// core type definitions

constexpr const ptrdiff_t POWERS_OF_3[16] = {1Z, 3Z, 9Z, 27Z, 81Z, 243Z, 729Z, 2187Z, 6561Z, 19683Z, 59049Z, 177147Z, 531441Z, 1594323Z, 4782969Z, 14348907Z};

typedef size_t GridCell;

typedef uint8_t VarValue;
constexpr const VarValue VV_UNKNOWN = 0;

[[gnu::always_inline]] constexpr inline VarValue gc_to_vv(GridCell value) {
    return (VarValue)(value + 1);
}

[[gnu::always_inline]] constexpr inline GridCell vv_to_gc(VarValue value) {
    return value - 1;
}

struct LookupTableClauseFunc {
    GridCell table[];
};

struct ClauseFunc {

    size_t number;

    enum class Type : uint8_t {
        LOOKUP_TABLE,
    };

    size_t var_count;
    Type type;
    union {
        LookupTableClauseFunc lookup_table;
    } data;

    ClauseFunc* copy_allocating() const {
        if (type == Type::LOOKUP_TABLE) {
            ClauseFunc* out = safe_malloc<ClauseFunc>(1, sizeof(ClauseFunc) + var_count * sizeof(GridCell));
            out->var_count = var_count;
            out->type = type;
            for (size_t i = 0; i < var_count; i++) {
                out->data.lookup_table.table[i] = data.lookup_table.table[i];
            }
            return out;
        } else {
            error("This error should not occur (invalid clause func type)");
        }
    }

};


struct Clause;

struct VarUse {
    Clause* clause;
    // for VLS backend trust me it needs it for the preprocessor too
    ptrdiff_t change;
};
 
struct Variable {

    size_t number;
    VarValue value;
    size_t use_count;
    VarUse uses[];

    inline bool is_unknown() const {
        return value == VV_UNKNOWN;
    }

    inline bool is_known() const {
        return value != VV_UNKNOWN;
    }

};


struct Clause {

    size_t number;
    ClauseFunc* func;
    // for VLS backend trust me it needs it for the preprocessor too
    ImplicTableResult* implication_pointer;
    size_t var_count;
    Variable* vars[];
};


// symmetries and symmetry transformations

typedef enum StaticSymmetry {
    C1,
    C2,
    C4,
    D2h,
    D2v,
    D2b,
    D2s,
    D4p,
    D4x,
    D8,
} StaticSymmetry;

typedef struct Transformations {
    bool flip_horizontal : 1;
    bool flip_vertical : 1;
    bool rotate_left : 1;
    bool rotate_right : 1;
    bool rotate_180 : 1;
    bool flip_diagonal : 1;
    bool flip_anti_diagonal : 1;
} Transformations;

//                 C1 , C2 , C4 , D2h, D2v, D2b, D2s, D4p, D4x, D8 
static const StaticSymmetry STATIC_SYMMETRY_JOIN[10][10] = {
    /* [C1 ] = */ {C1 , C2 , C4 , D2h, D2v, D2b, D2s, D4p, D4x, D8 },
    /* [C2 ] = */ {C2 , C2 , C4 , D4p, D4p, D4x, D4x, D4p, D4x, D8 },
    /* [C4 ] = */ {C4 , C4 , C4 , D8 , D8 , D8 , D8 , D8 , D8 , D8 },
    /* [D2h] = */ {D2h, D4p, D8 , D2h, D4p, D8 , D8 , D4p, D8 , D8 },
    /* [D2v] = */ {D2v, D4p, D8 , D4p, D2v, D8 , D8 , D4p, D8 , D8 },
    /* [D2b] = */ {D2b, D4x, D8 , D8 , D8 , D2b, D4x, D8 , D4x, D8 },
    /* [D2s] = */ {D2s, D4x, D8 , D8 , D8 , D4x, D2s, D8 , D4x, D8 },
    /* [D4p] = */ {D4p, D4p, D8 , D4p, D4p, D8 , D8 , D4p, D8 , D8 },
    /* [D4x] = */ {D4x, D4x, D8 , D8 , D8 , D4x, D4x, D8 , D4x, D8 },
    /* [D8 ] = */ {D8 , D8 , D8 , D8 , D8 , D8 , D8 , D8 , D8 , D8 },
};

//                 C1 , C2 , C4 , D2h, D2v, D2b, D2s, D4p, D4x, D8 
static const StaticSymmetry STATIC_SYMMETRY_MEET[10][10] = {
    /* [C1 ] = */ {C1 , C1 , C1 , C1 , C1 , C1 , C1 , C1 , C1 , C1 },
    /* [C2 ] = */ {C1 , C2 , C2 , C1 , C1 , C1 , C1 , C2 , C2 , C2 },
    /* [C4 ] = */ {C1 , C2 , C4 , C1 , C1 , C1 , C1 , C2 , C2 , C4 },
    /* [D2h] = */ {C1 , C1 , C1 , D2h, C1 , C1 , C1 , D2h, C1 , D2h},
    /* [D2v] = */ {C1 , C1 , C1 , C1 , D2v, C1 , C1 , D2v, C1 , D2v},
    /* [D2b] = */ {C1 , C1 , C1 , C1 , C1 , D2b, C1 , C1 , D2b, D2b},
    /* [D2s] = */ {C1 , C1 , C1 , C1 , C1 , C1 , D2s, C1 , D2s, D2s},
    /* [D4p] = */ {C1 , C2 , C2 , D2h, D2v, C1 , C1 , D4p, C2 , D4p},
    /* [D4x] = */ {C1 , C2 , C2 , C1 , C1 , D2b, D2s, C2 , D4x, D4x},
    /* [D8 ] = */ {C1 , C2 , C4 , D2h, D2v, D2b, D2s, D4p, D4x, D8 },
};

bool static_symmetry_contains(StaticSymmetry container, StaticSymmetry value) {
    return STATIC_SYMMETRY_JOIN[container][value] == container;
}

Transformations static_symmetry_to_transforms(StaticSymmetry symmetry) {
    Transformations out;
    out.flip_horizontal = static_symmetry_contains(symmetry, D2h);
    out.flip_vertical = static_symmetry_contains(symmetry, D2v);
    out.rotate_left = static_symmetry_contains(symmetry, C4);
    out.rotate_right = static_symmetry_contains(symmetry, C4);
    out.rotate_180 = static_symmetry_contains(symmetry, C2);
    out.flip_diagonal = static_symmetry_contains(symmetry, D2b);
    out.flip_anti_diagonal = static_symmetry_contains(symmetry, D2s);
    return out;
}

StaticSymmetry transforms_to_static_symmetry(Transformations t) {
    bool iC2 = t.rotate_180;
    bool iC4 = t.rotate_left || t.rotate_right;
    bool iD2h = t.flip_horizontal;
    bool iD2v = t.flip_vertical;
    bool iD2b = t.flip_diagonal;
    bool iD2s = t.flip_anti_diagonal;
    if ((iD2h || iD2v) && (iD2b || iD2s)) {
        return D8;
    } else if (iC2) {
        if (iC4) {
            if (iD2h || iD2v || iD2s || iD2b) {
                return D8;
            } else {
                return C4;
            }
        } else {
            if (iD2h || iD2v) {
                return D4p;
            } else if (iD2b || iD2s) {
                return D4x;
            } else {
                return C2;
            }
        }
    } else {
        if (iD2h && iD2v) {
            return D4p;
        } else if (iD2b && iD2s) {
            return D4x;
        } else if (iD2h) {
            return D2h;
        } else if (iD2v) {
            return D2v;
        } else if (iD2s) {
            return D2s;
        } else if (iD2b) {
            return D2b;
        } else {
            return C1;
        }
    }
}
