
Main:
* GUI

VLS backend:
* preprocessing: custom set_cell_and_propagate that also does aliases in `vls::Preprocessor::check_variable_implications`
* preprocessing: run every possible search order up to some depth
* add inprocessing somehow??? requires redesigning ULP to allow copies...
* better max partial scoring

Scripting:
* grid methods (particularly apply_wrap)
* fix number -> state_specifier implicit casting to only allow state counts
* more builtins
* constrain statement
* user-defined functions
* multi-rule
* string concat and methods
* actually also slap some good idea methods on all the types
* fs and stdin access, so you can write meta search programs as scripts
