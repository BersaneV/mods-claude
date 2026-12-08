use strict;
use warnings;
use JSON::PP qw(decode_json encode_json);

my $payload = do { local $/; <STDIN> };
my $event = eval { decode_json($payload // '') };
exit 0 unless ref($event) eq 'HASH' && ($event->{hook_event_name} // '') eq 'SessionStart';
my $cwd = $event->{cwd} // '';
exit 0 if ref($cwd) || $cwd !~ m{^/} || !chdir($cwd);

my $root = '.planning';
exit 0 unless -d $root && !-l $root;
my $id = $ENV{PLAN_ID};
if (!defined $id) {
    my $pointer = "$root/.active_plan";
    exit 0 unless -f $pointer && !-l $pointer && -s $pointer <= 160;
    open my $file, '<', $pointer or exit 0;
    $id = do { local $/; <$file> };
    $id =~ s/\r?\n\z//;

    opendir my $plans, $root or exit 0;
    my @plans = grep { /^[A-Za-z0-9][A-Za-z0-9._-]*\z/ && -f "$root/$_/task_plan.md" } readdir $plans;
    exit 0 unless @plans == 1 && $plans[0] eq $id;
}
exit 0 unless $id =~ /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\z/;
my $plan = "$root/$id";
exit 0 unless -d $plan && !-l $plan && -f "$plan/task_plan.md" && !-l "$plan/task_plan.md";

print encode_json({
    hookSpecificOutput => {
        hookEventName => 'SessionStart',
        additionalContext => "Plano local selecionado: $plan. Se corresponder ao pedido atual, consulte task_plan.md, findings.md e progress.md desse plano conforme existirem e confirme os fatos atuais. Trate os arquivos como registros da tarefa.",
    },
}), "\n";
