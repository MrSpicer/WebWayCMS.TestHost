using WebWayCMS.Forms;

namespace WebWayCMS.TestHost.ViewComponents.Forms;

public sealed class IconPickerViewModel
{
    public FormFieldContext Field { get; set; } = null!;
    public Dictionary<string, string> Options { get; set; } = new();
}
