using Microsoft.AspNetCore.Mvc;

using WebWayCMS.Attributes;

namespace WebWayCMS.TestHost.Controllers;

[CmsRoute("/lab/routes", Order = 0, NavigationName = "CmsRoute Tests")]
[CmsRoute("/lab/routes/simple", Order = 10, Action = "Simple", NavigationName = "Simple")]
[CmsRoute("/lab/routes/hello/{name}", Order = 20, Action = "HelloName")]
[CmsRoute("/lab/routes/product/{id:int}", Order = 30, Action = "ProductId")]
[CmsRoute("/lab/routes/search/{query?}", Order = 40, Action = "Search")]
[CmsRoute("/lab/routes/item/{id:guid}", Order = 50, Action = "ItemId")]
[CmsRoute("/lab/routes/page-{slug}", Order = 60, Action = "PageSlug")]
[CmsRoute("/lab/routes/docs/{**path}", Order = 70, Action = "DocsPath")]
[CmsRoute("/lab/routes/multi/a", Order = 80, Action = "MultiA", NavigationName = "Multi A")]
[CmsRoute("/lab/routes/multi/b", Order = 81, Action = "MultiB", NavigationName = "Multi B")]
[CmsRoute("/lab/routes/custom-action", Order = 90, Action = "Custom")]
[CmsRoute("/lab/routes/constraints/regex/{slug:regex(^[a-z]+$)}", Order = 100, Action = "RegexSlug")]
public class CodeTestController : Controller
{
    public IActionResult Index()
    {
        ViewData["Title"] = "CmsRoute Tests";
        return View();
    }

    public IActionResult Simple()
    {
        ViewData["Title"] = "Simple Route";
        return View();
    }

    public IActionResult HelloName(string name)
    {
        ViewData["Title"] = "Hello {name}";
        ViewData["Pattern"] = "/lab/routes/hello/{name}";
        ViewData["ParamName"] = name;
        return View();
    }

    public IActionResult ProductId(int id)
    {
        ViewData["Title"] = "Product {id:int}";
        ViewData["Pattern"] = "/lab/routes/product/{id:int}";
        ViewData["ParamValue"] = id;
        return View();
    }

    public IActionResult Search(string? query)
    {
        ViewData["Title"] = "Search {query?}";
        ViewData["Pattern"] = "/lab/routes/search/{query?}";
        ViewData["ParamValue"] = query;
        return View();
    }

    public IActionResult ItemId(Guid id)
    {
        ViewData["Title"] = "Item {id:guid}";
        ViewData["Pattern"] = "/lab/routes/item/{id:guid}";
        ViewData["ParamValue"] = id;
        return View();
    }

    public IActionResult PageSlug(string slug)
    {
        ViewData["Title"] = "Page-{slug}";
        ViewData["Pattern"] = "/lab/routes/page-{slug}";
        ViewData["ParamValue"] = slug;
        return View();
    }

    public IActionResult DocsPath(string? path)
    {
        ViewData["Title"] = "Docs {**path}";
        ViewData["Pattern"] = "/lab/routes/docs/{**path}";
        ViewData["ParamValue"] = path ?? "(no path)";
        return View();
    }

    public IActionResult MultiA()
    {
        ViewData["Title"] = "Multi A";
        ViewData["Pattern"] = "/lab/routes/multi/a";
        return View();
    }

    public IActionResult MultiB()
    {
        ViewData["Title"] = "Multi B";
        ViewData["Pattern"] = "/lab/routes/multi/b";
        return View();
    }

    [ActionName("Custom")]
    public IActionResult CustomAction()
    {
        ViewData["Title"] = "Custom Action";
        ViewData["Pattern"] = "/lab/routes/custom-action (Action = \"Custom\")";
        return View("CustomAction");
    }

    public IActionResult RegexSlug(string slug)
    {
        ViewData["Title"] = "Regex {slug:regex}";
        ViewData["Pattern"] = "/lab/routes/constraints/regex/{slug:regex(^[a-z]+$)}";
        ViewData["ParamValue"] = slug;
        return View();
    }
}
