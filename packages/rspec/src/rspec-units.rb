# frozen_string_literal: true

# The rspec runner plugin's half inside the project's RSpec: `plugin.ts` adds this file to
# `SPEC_OPTS` as `--require`, so RSpec loads it after its options are read and before it
# loads any spec file. It runs in the project's own Ruby, so it requires nothing of skore's.
#
# - **Proven files are not loaded.** The files `SKORE_UNITS_PROVEN` names are taken out of
#   `files_to_run`. Where none is left, the process ends here, before any spec file loads.
# - **Each passing file is recorded** the moment its last top-level group finishes, in
#   every file `SKORE_UNITS_OUT` names: one path from the root a line, the whole line and its
#   newline in one write, so a run that is killed keeps what it proved.
# - **A file is proven only when every example RSpec chose in it passed**: none failed, none
#   was pending or skipped, at least one ran, no hook outside an example failed while it ran,
#   and the run is not a dry run. A file that failed to load runs no example, so it proves
#   nothing.
#
# It takes its variables out of `ENV` as it reads them, so an RSpec that a spec starts
# inherits the `--require` but records nothing.

module SkoreRSpecUnits
  module_function

  def take(name)
    value = ENV.delete(name)
    value.nil? || value.empty? ? nil : value
  end

  def real(path)
    File.realpath(path)
  rescue SystemCallError
    File.expand_path(path)
  end

  def from_root(root, path)
    real = real(path)
    real.start_with?("#{root}/") ? real.delete_prefix("#{root}/") : nil
  end

  # Records each file once every top-level group of it has finished, with all it ran passed.
  class Listener
    def initialize(root, outs, files)
      @root = root
      @outs = outs
      @files = files
      @groups = Hash.new(0)
      @expected = Hash.new(0)
      @passed = Hash.new(0)
      @doubted = {}
      @of = {}
    end

    def file_of(group)
      @of.fetch(group) do
        @of[group] = @files[SkoreRSpecUnits.real(group.metadata[:absolute_file_path])]
      end
    end

    def start(world)
      world.example_groups.each do |group|
        file = file_of(group)
        next if file.nil?

        @groups[file] += 1
        @expected[file] += world.example_count([group])
      end
    end

    def top_file(example)
      file_of(example.example_group.parent_groups.last)
    end

    def example_passed(notification)
      file = top_file(notification.example)
      @passed[file] += 1 unless file.nil?
    end

    def example_failed(notification)
      doubt(top_file(notification.example))
    end

    def example_pending(notification)
      doubt(top_file(notification.example))
    end

    def doubt(file)
      @doubted[file] = true unless file.nil?
    end

    def example_group_finished(notification)
      group = notification.group
      return unless group.top_level?

      file = file_of(group)
      return if file.nil? || !@groups.key?(file)

      doubt(file) if RSpec.world.respond_to?(:non_example_failure) && RSpec.world.non_example_failure
      @groups[file] -= 1
      prove(file) if @groups[file].zero?
    end

    def prove(file)
      return if @doubted[file] || @expected[file].zero? || @passed[file] != @expected[file]

      line = "#{file}\n"
      @outs.each { |out| File.open(out, "a") { |io| io.syswrite(line) } }
    end
  end

  def install
    proven_file = take("SKORE_UNITS_PROVEN")
    outs = (take("SKORE_UNITS_OUT") || "").split("\n").reject(&:empty?)
    counts = take("SKORE_RSPEC_COUNTS")
    root = take("SKORE_RSPEC_ROOT")
    return if root.nil?

    root = real(root)
    proven = proven_file.nil? || !File.exist?(proven_file) ? [] : File.read(proven_file).split("\n")
    config = RSpec.configuration
    all = config.files_to_run
    left = all.reject { |path| proven.include?(from_root(root, path)) }
    config.files_to_run = left
    File.write(counts, "#{left.length} #{all.length - left.length}\n") unless counts.nil?

    if left.empty? && !all.empty?
      $stdout.flush
      $stderr.flush
      exit!(0)
    end

    return if outs.empty? || config.dry_run?

    files = {}
    left.each do |path|
      unit = from_root(root, path)
      files[real(path)] = unit unless unit.nil?
    end
    listener = Listener.new(root, outs, files)
    config.before(:suite) do
      listener.start(RSpec.world)
      config.reporter.register_listener(
        listener, :example_passed, :example_failed, :example_pending, :example_group_finished
      )
    end
  end
end

SkoreRSpecUnits.install
