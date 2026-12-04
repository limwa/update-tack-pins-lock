let
  inherit ((import ./.tack) {}) flake-compat;

  flake = import flake-compat {src = ./.;};
in
  flake.shellNix
